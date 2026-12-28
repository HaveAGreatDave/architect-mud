// THE OSTREK COURIER 2076'S CAB: the reference truck cab to the 2076 bar (docs/proposals/hover-rigs.md).
//
// A refit, as the Drake 2076 is (`P.refit`), on the stock truck's walls. The wheel, console, pedals, doors,
// overhead and seats are interior-bigrig-kit.js, made to this file's `LOOK`: walnut, brass and oxblood. They
// keep the stock cab's places, so every control and every trinket does too. This file brings the board that
// replaces the clusters, stacks and switch banks:
//   - a leather wing door to door, with a shelf behind it;
//   - one band of glass on the wing's face, four live pages on it and thirteen glass keys along its foot;
//   - a projected HUD low in the screen, with the Jake and the clutch mirrored in its corners;
//   - a hologram of the rig on the shelf that bends at the pin with the real trailer angle;
//   - light lines in the alert colour, pages that boot in turn on the key, keys that light for the hand.
//
// The hotspots' ids are CAB_CTL keys (cab-view.js): a truck's click is the shelf button's own click, so
// a key here does exactly what the same switch does in any other cab, or nothing if the truck hasn't
// got it. `live.ctl` says which switches exist and how they stand; a disabled one has no hotspot.
//
// Every readout is a sim value. The walls and the wing take the colourway (cab-trim.js EDITION_TRIM is
// the factory's cream; the bench can change it), and the light lines take its glow until an alert
// turns them. Frame as interior-kit.js: shell metres, eye at the origin, +x right, +y forward, +z up.
import { makeKit, C, clamp, lerp, SHINY, TEXTURE } from './interior-kit.js';
import { hotspotHalo, eased, pressPulse, HALO, bootAge, reveal, alertLight, sweep, lightLine, bandFrame, glassBand,
  holoFrame, holoProjector, lensLamp, wallSec, HOLO_LINE, HOLO_AMBER, HOLO_RED, HUD_LINE, HUD_AMBER, HUD_RED } from './interior-cockpit-kit.js';
import { loft } from './interior-fit.js';
import { surf, solid, boxPad, turned, facing, mug, flask, RUBBER, DARK, STEEL } from './interior-bigrig-kit.js';
import { MPH_KMH } from './world-scale.js';

const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

export const CR76_TRIM = {
  carbon: [30, 32, 36], tub: [24, 26, 29], brass: [186, 150, 78], brassDk: [120, 94, 46], engrave: [44, 32, 16],
  screen: [6, 11, 13], keyOff: [38, 44, 48], segOff: [20, 32, 34], green: [120, 230, 150], red: [235, 60, 48], amber: [255, 176, 64],
};
const T = CR76_TRIM;
for (const k of ['carbon', 'tub']) TEXTURE.set(T[k], 'plastic');
for (const k of ['brass', 'brassDk']) TEXTURE.set(T[k], 'brushed');
SHINY.set(T.carbon, { spec: 0.45, pow: 30 });
SHINY.set(T.brass, { spec: 0.85, pow: 44 });
SHINY.set(T.screen, { spec: 0.6, pow: 60 });
// The wing's skin: the colourway's own dash key, as stitched hide.
const HIDE = { lv: 1.55, spec: 0.26, pow: 12, grain: 0.015, tex: 'leather' };
// The room's surfaces. The stock grain is stipple tuned for dark plastic, and on a pale colourway it
// reads as concrete, so this cab's room is hide, cloth and carpet with the grain nearly off.
const ROOM_MATS = {
  hard: { lv: 1.18, spec: 0.30, pow: 20, grain: 0.012, tex: 'leather' }, soft: { lv: 1.24, spec: 0.22, pow: 10, grain: 0.012, tex: 'leather' },
  card: { lv: 1.30, spec: 0.24, pow: 12, grain: 0.012, tex: 'leather' }, lower: { lv: 0.62, spec: 0.22, pow: 14, grain: 0.02, tex: 'carpet' },
  fabric: { lv: 2.3, spec: 0, pow: 1, grain: 0.012, tex: 'fabric' }, floor: { lv: 2.2, spec: 0.05, pow: 4, grain: 0.02, tex: 'carpet' },
};

// The furniture (interior-bigrig-kit.js): cream hide and walnut, with brass where a hand goes, after the pearl
// body and its gold coach lines.
const WALNUT = solid([74, 44, 24], 'wood', 0.42, 30), BRASS = solid(T.brass, 'brushed', 0.85, 44), OX = solid([92, 34, 26], 'leather', 0.26, 14);
const LOOK = {
  roll: surf('dash', HIDE), top: surf('dash', { ...HIDE, lv: 1.45 }), knee: surf('dash', { ...HIDE, lv: 1.2 }), strip: WALNUT, metal: BRASS, bezel: BRASS, stitch: T.brassDk,
  carpet: solid([84, 72, 62], 'carpet'), mat: solid([64, 56, 50], 'carpet'), side: surf('dash', { ...HIDE, lv: 1.05 }), console: surf('dash', { ...HIDE, lv: 1.36 }),
  seatA: surf('dash', { ...HIDE, lv: 1.5 }), seatB: solid([126, 76, 44], 'perf', 0.24, 14), piping: BRASS, gaiter: solid([70, 42, 28], 'leather', 0.24, 12),
  header: surf('dash', { ...HIDE, lv: 1.35 }), headliner: surf('hdr', ROOM_MATS.fabric), visor: surf('dash', { ...HIDE, lv: 1.45 }), quilt: surf('dash', { ...HIDE, lv: 1.35, tex: 'quilt' }), curtain: solid([112, 38, 30], 'suede'), handle: solid([126, 76, 44], 'leather', 0.24, 14),
  shroud: solid([46, 36, 30], 'leather', 0.2, 12), mirror: solid([224, 222, 214], 'paint', 0.6, 40), mirrors: ['case', 'case'],
  knob: solid([88, 52, 28], 'wood', 0.6, 40), knobTop: [30, 22, 16], face: [15, 14, 12], ink: [238, 228, 200], needle: [255, 122, 60],
  vents: [{ x: -0.465 }, { x: 0.305 }, { x: 0.875 }, { x: 1.605 }], glove: [0.96, 1.52],
  dials: [{ x: 0.425, name: 'FUEL', read: (L) => num(L.fuel, 1), warn: [0, 0.15] }, { x: 0.59, name: 'BRAKE', read: (L) => num(L.brakeTemp), warn: [0.7, 1] }, { x: 0.745, clock: true }],
  wheel: { rim: solid([82, 48, 26], 'wood', 0.6, 40), rimB: OX, grips: [[-28, 28], [152, 208]], spokes: [-90, 0, 180], spoke: solid([176, 178, 184], 'brushed', 0.9, 60), boss: OX, pad: solid([30, 24, 20], 'leather', 0.24, 14), word: 'OSTREK', ink: T.brass, wordH: 0.0125 },
  freight(S, E, z) {
    mug(E, S.K, [0.735, 0.035, z + 0.004], solid([222, 214, 194], 'paint', 0.5, 40));
    boxPad(E, [0.31, 0.35], [-0.01, 0.13], [z + 0.004, z + 0.020], 0.004, solid([96, 34, 30], 'leather', 0.2, 12)); boxPad(E, [0.313, 0.347], [-0.006, 0.126], [z + 0.007, z + 0.017], 0.001, solid([222, 214, 190]), { seg: 1 });
  },
};

export function courier2076Profile(base) {
  return { ...base, label: 'Courier 2076 cab',
    refit: { tier: 2, glow: [57, 208, 196], dashToy: SHELF_TOY, mats: ROOM_MATS, look: LOOK, fit: cr76Fit,
      get band() { return { dash: DASH, curve: dashCurve, pages: SCREENS, v: PAGE_V, h: SCREEN_H, hood: { x: -0.03, w: 0.215 } }; } },
    hotspots(live) { return cr76Hotspots(this, live); } };
}

// The one place live is read.
function readings(live) {
  const L = live || {}, phi = L.trailerPhi;
  return {
    L, kmh: Math.max(0, Math.abs(num(L.mph))) * MPH_KMH, rpm: clamp(num(L.rpm), 0, 1.05), fuel: clamp(num(L.fuel, 1), 0, 1),
    gear: String(L.gear ?? 'N').replace('½', '').replace('—', '-').slice(0, 2),
    phi: phi == null ? null : num(phi), brake: clamp(num(L.brakeTemp), 0, 1), fading: !!L.fading,
    powered: L.powered !== false, lamps: L.lamps || {}, hdg: num(L.hdg), hour: L.hour == null ? null : num(L.hour),
    legFrac: clamp(num(L.legFrac), 0, 1), legLeft: L.legLeft == null ? null : Math.max(0, num(L.legLeft)), aim: L.aim || null,
    elecOut: !!L.elecOut, clutch: clamp(num(L.pedals?.clutch), 0, 1), jake: !!L.lamps?.jake,
    glow: Array.isArray(L.glow) && L.glow.length === 3 && L.glow.every(Number.isFinite) ? L.glow : [57, 208, 196],
  };
}

// ── THE WING ── The band's lower edge runs door to door in the screen's own shallow curve.
const DASH = { xL: -0.57, xR: 1.67, yMid: 0.652, sag: 0.045, z0: -0.415, h: 0.18, lean: 0.42 };
const dashCurve = (P) => (s) => {
  const x = lerp(DASH.xL, DASH.xR, s), q = (x - P.xCentre) / P.halfW;
  const dy = -2 * DASH.sag * q / P.halfW;
  return { p: [x, DASH.yMid - DASH.sag * q * q, DASH.z0], f: norm([-dy, 1, 0]) };
};
const sOf = (x) => (x - DASH.xL) / (DASH.xR - DASH.xL);
const bandPanel = (K, P, x, v, lift = 0.005) => bandFrame(dashCurve(P), DASH.lean).at(K, sOf(x), v, lift);
// The glass's top edge, across the dash and up from its foot.
const GT = [DASH.h * DASH.lean / Math.hypot(1, DASH.lean), DASH.h / Math.hypot(1, DASH.lean)];
const SHELF_Z = DASH.z0 + GT[1] + 0.006;
const SHELF_TOY = [0.92, DASH.yMid + GT[0] + 0.05, SHELF_Z];

// ── THE KEYS ── Along the band's foot, either side of the wheel, in the order the stock banks use.
const KEY_ROW = { left: ['key', 'heads', 'dome', 'jake', 'cruise', 'horn'], right: ['park', 'trailer', 'pump', 'exit', 'latch', 'galley', 'auto'] };
const KEY_NAME = { key: 'KEY', heads: 'LAMPS', dome: 'CAB', jake: 'JAKE', cruise: 'CRUISE', horn: 'HORN',
  park: 'PARK', trailer: 'AIR', pump: 'PUMP', exit: 'EXIT', latch: 'DOORS', galley: 'GALLEY', auto: 'AUTO' };
const KEY_STEP = 0.068, KEY_V = 0.027, KEY_HW = 0.031, KEY_HH = 0.0165;
const keyX = (bank, i) => (bank === 'left' ? -0.53 + i * KEY_STEP : 0.19 + i * KEY_STEP);
function keyCells(L) {
  const c = L && L.ctl;
  if (!c) return [];
  const all = [...(c.left || []), ...(c.right || [])], out = [];
  for (const bank of ['left', 'right']) KEY_ROW[bank].forEach((key, i) => {
    const cell = all.find((x) => x.key === key);
    if (cell) out.push({ ...cell, x: keyX(bank, i) });
  });
  return out;
}
export function cr76Hotspots(P, live) {
  const K = makeKit(() => {});
  return keyCells(live || {}).filter((c) => c.enabled)
    .map((c) => ({ id: c.key, p: bandPanel(K, P, c.x, KEY_V, 0.004).pt(0, 0, 0.01), r: 0.028, kind: 'click' }));
}

// ── THE PAGES ── Panel metres, centred; a page runs ±sc.w across and ±SCREEN_H up.
const SCREENS = [
  { id: 'route', x: -0.345, w: 0.125, boot: 0.3 },
  { id: 'drive', x: -0.03, w: 0.175, boot: 0 },
  { id: 'rig', x: 0.285, w: 0.122, boot: 0.15 },
  { id: 'sys', x: 0.56, w: 0.135, boot: 0.45 },
];
const SCREEN_H = 0.058, PAGE_V = 0.109;
const LABEL = 0.0115;
const pad = (n, w) => String(Math.round(n)).padStart(w, ' ').slice(-w);
const CARD = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

function bar(Pn, x0, x1, y, h, frac, rgb, emis = 0.9) {
  Pn.rect(x0, y, x1, y + h, T.segOff, 0, 0.0015);
  if (frac > 0.002) Pn.rect(x0, y, lerp(x0, x1, frac), y + h, rgb, emis, 0.0025);
}
function drivePage(Pn, R, G) {
  // The revs across the top, the band's one bright sweep, amber then red toward the stop.
  const N = 28, x0 = -0.163, x1 = 0.163, w = (x1 - x0) / N;
  for (let i = 0; i < N; i++) {
    const at = (i + 1) / N, on = R.rpm >= at - 0.5 / N;
    const rgb = at > 0.93 ? T.red : at > 0.8 ? T.amber : G;
    Pn.rect(x0 + i * w + 0.0012, 0.030, x0 + (i + 1) * w - 0.0012, 0.046, on ? rgb : T.segOff, on ? 0.95 : 0, 0.0025);
  }
  Pn.digits(-0.16, -0.05, 0.064, pad(R.kmh, 3), G, false);
  Pn.text('KM/H', -0.012, -0.040, LABEL, G, 0.6, 0.003);
  Pn.digits(0.082, -0.05, 0.064, R.gear.padStart(2, ' '), [236, 244, 240], false);
  Pn.text('GEAR', 0.045, -0.040, LABEL, G, 0.6, 0.003);
}
function routePage(Pn, R, G) {
  if (R.elecOut) { Pn.text('NO SIGNAL', 0, 0, 0.014, T.amber, 0.8, 0.003); return; }
  const h = ((R.hdg % 360) + 360) % 360;
  Pn.digits(-0.114, 0.004, 0.034, String(Math.round(h) % 360).padStart(3, '0'), G, false);
  Pn.text(CARD[Math.round(h / 45) % 8], -0.012, 0.029, 0.014, [236, 244, 240], 0.9, 0.003);
  Pn.text('HDG', -0.012, 0.011, LABEL, G, 0.6, 0.003);
  if (R.legLeft != null) {
    Pn.digits(0.026, 0.004, 0.034, pad(R.legLeft, 3).slice(-3), [236, 244, 240], false);
    Pn.text('KM', 0.109, 0.012, LABEL, G, 0.6, 0.003);
  }
  bar(Pn, -0.112, 0.112, -0.016, 0.006, R.legFrac, G);
  const aim = String(R.aim || 'NO ROUTE').toUpperCase().replace(/[^A-Z0-9 /-]/g, ' ').slice(0, 18);
  Pn.fitText(aim, 0, -0.038, 0.22, 0.012, [204, 222, 216], 0.6, 0.003);
}
// The rig from above, nose right, the box swung about the pin by the real angle.
function rigPage(Pn, R, G) {
  const px = 0.012, py = 0.022, col = R.fading ? T.red : G;
  const cab = (x0, x1, hw) => [[px + x0, py - hw], [px + x1, py - hw], [px + x1, py + hw], [px + x0, py + hw]];
  Pn.plate(cab(-0.010, 0.050, 0.013), [40, 66, 66], 0.3, 0.002);
  Pn.plate(cab(0.050, 0.086, 0.020), col, 0.9, 0.0025);
  if (R.phi != null) {
    const a = R.phi * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
    // Held inside the page at a jackknife; the angle under it stays the true one.
    const rot = ([x, y]) => [px + x * c - y * s, clamp(py + x * s + y * c, -0.012, SCREEN_H - 0.006)];
    Pn.plate([[-0.112, -0.016], [0.005, -0.013], [0.005, 0.013], [-0.112, 0.016]].map(rot), [236, 244, 240], 0.75, 0.003);
    Pn.text('HITCH ' + Math.round(Math.abs(R.phi)) + ' DEG', 0, -0.025, LABEL, G, 0.7, 0.003);
  } else Pn.text('BOBTAIL', 0, -0.025, LABEL, G, 0.7, 0.003);
  Pn.text('BRAKE', -0.086, -0.045, LABEL, R.fading ? T.red : G, 0.7, 0.003);
  bar(Pn, -0.048, 0.110, -0.049, 0.008, R.brake, R.fading ? T.red : R.brake > 0.42 ? T.amber : G);
}
function sysPage(Pn, R, G) {
  Pn.text('FUEL', -0.106, 0.040, LABEL, R.fuel < 0.15 ? T.amber : G, 0.7, 0.003);
  bar(Pn, -0.072, 0.122, 0.035, 0.010, R.fuel, R.fuel < 0.15 ? T.amber : G);
  const L = R.lamps;
  [['FUEL', L.fuel, T.amber], ['BRAKE', L.brake, T.red], ['JAKE', L.jake, G],
    ['WIPER', L.wipe, G], ['TRAIL', L.trail, T.amber], ['DAMAGE', L.dmg, T.red]].forEach(([name, on, rgb], i) =>
    lensLamp(Pn, -0.086 + (i % 3) * 0.086, 0.010 - (i / 3 | 0) * 0.033, 0.080, 0.027, !!on, rgb, name));
}

// ── THE HUD ── Lines and lettering in the screen, low, nothing on the three sight lines.
function hud(K, R, G, warn, caution) {
  const H = K.panel([0, 0.78, -0.145], [1, 0, 0], [0, 0, 1], 'dash', 0);
  const col = warn ? HUD_RED : caution ? HUD_AMBER : HUD_LINE, e = 0.9;
  H.text(pad(R.kmh, 3).trim(), -0.135, 0.0, 0.0145, col, e, 0.001);
  H.text('KM/H', -0.135, -0.019, 0.0095, col, 0.6, 0.001);
  H.text(R.gear, 0.135, 0.0, 0.0145, col, e, 0.001);
  H.text('GEAR', 0.135, -0.019, 0.0095, col, 0.6, 0.001);
  // The low controls, mirrored: the Jake's lamp and the clutch's travel.
  H.text('JAKE', -0.215, 0.0, 0.0095, R.jake ? [255, 214, 120] : col, R.jake ? 1 : 0.28, 0.001);
  H.text('CLU', 0.215, 0.006, 0.0095, col, 0.5, 0.001);
  H.rect(0.195, -0.014, 0.235, -0.0115, col, 0.25, 0.001);
  if (R.clutch > 0.01) H.rect(0.195, -0.014, lerp(0.195, 0.235, R.clutch), -0.0115, col, e, 0.0015);
  // The lane ahead, as two ticks either side of the sight line, and the next stop.
  for (const s of [-1, 1]) H.plate([[s * 0.070, -0.018], [s * 0.074, -0.018], [s * 0.046, 0.016], [s * 0.043, 0.016]], col, 0.45, 0.001);
  if (R.legLeft != null && !R.elecOut) H.text(pad(R.legLeft, 3).trim() + ' KM', 0, -0.024, 0.0095, col, 0.55, 0.001);
}

// ── THE HOLOGRAM ── The rig in its own frame, nose forward, turned to show its flank. A small model of
// the same stations the body is built on; the box swings about the pin with the real angle, and the
// pads pulse with the revs.
const HSC = 0.28, PIN_F = -0.003;
const hp = (f, g, h) => [g * HSC, (f - 0.05) * HSC, (h - 0.15) * HSC];
function holoBox(H, f0, f1, w, h0, h1, rgb, turn = null) {
  const m = (f, g, h) => { const q = turn ? turn(f, g) : [f, g]; return hp(q[0], q[1], h); };
  const c = [[f0, -w], [f1, -w], [f1, w], [f0, w]];
  for (let i = 0; i < 4; i++) {
    const a = c[i], b = c[(i + 1) % 4];
    H.line(m(a[0], a[1], h0), m(b[0], b[1], h0), 0.0011, rgb);
    H.line(m(a[0], a[1], h1), m(b[0], b[1], h1), 0.0011, rgb);
    H.line(m(a[0], a[1], h0), m(a[0], a[1], h1), 0.0011, rgb);
  }
}
function holoRig(K, c, R, lit) {
  const H = holoFrame(K, c, 0, 0, -32);
  const col = R.fading ? HOLO_RED : R.brake > 0.42 ? HOLO_AMBER : HOLO_LINE;
  holoBox(H, 0.12, 0.415, 0.15, 0.03, 0.128, HOLO_LINE);                        // lower body
  for (const s of [-1, 1]) {
    H.line(hp(0.384, s * 0.146, 0.128), hp(0.262, s * 0.116, 0.248));          // the screen's edges
    H.line(hp(0.262, s * 0.116, 0.248), hp(0.150, s * 0.116, 0.248));
    H.line(hp(0.150, s * 0.116, 0.248), hp(0.122, s * 0.118, 0.224));
    H.line(hp(0.122, s * 0.118, 0.224), hp(0.122, s * 0.146, 0.128));
    H.line(hp(0.124, s * 0.106, 0.226), hp(0.124, s * 0.106, 0.288), 0.0011, HOLO_AMBER);   // the fins
    H.line(hp(0.124, s * 0.106, 0.288), hp(0.205, s * 0.106, 0.244), 0.0011, HOLO_AMBER);
  }
  H.line(hp(0.262, -0.116, 0.248), hp(0.262, 0.116, 0.248));
  H.line(hp(0.150, -0.116, 0.248), hp(0.150, 0.116, 0.248));
  holoBox(H, -0.075, 0.12, 0.093, 0.05, 0.082, HOLO_LINE);                      // the frame
  // The pads: rings that breathe with the revs (the rate is decoration, the swell is the rpm).
  const pulse = 1 + (lit ? 0.18 * R.rpm * Math.sin(wallSec() * 7) : 0);
  for (const f of [0.372, 0.215, -0.010]) for (const s of [-1, 1]) {
    H.ring(hp(f, s * 0.112, 0.016), 0.040 * HSC * pulse, [1, 0, 0], [0, 1, 0], 0.0009, 12, lit ? HOLO_LINE : HOLO_AMBER);
  }
  if (R.phi == null) return;
  const a = R.phi * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
  const turn = (f, g) => [PIN_F + (f - PIN_F) * cs - g * sn, (f - PIN_F) * sn + g * cs];
  holoBox(H, -0.443, -0.003, 0.153, 0.075, 0.35, col, turn);
}

export function cr76Fit(P, live, push) {
  const K = makeKit(push), R = readings(live), G = R.glow, xC = P.xCentre;
  const lit = R.powered, boot = bootAge(live);
  const warn = lit && (R.fading || !!R.lamps.dmg), caution = lit && (R.fuel < 0.15 || R.brake > 0.42);
  const al0 = alertLight(caution, warn), al = { rgb: !caution && !warn ? G : al0.rgb, k: al0.k };
  const lineK = (k) => (lit ? k * al.k : 0.05);

  // ── THE WING: hide over the top, carbon under the lip ──
  const curve = dashCurve(P), N = 28;
  const top = [GT, [GT[0] + 0.05, GT[1] + 0.008], [GT[0] + 0.11, GT[1] - 0.012], [GT[0] + 0.15, GT[1] - 0.075], [GT[0] + 0.155, -0.02]];
  const at = (c, f, z) => [c.p[0] + c.f[0] * f, c.p[1] + c.f[1] * f, c.p[2] + z];
  const ss = Array.from({ length: N + 1 }, (_, i) => i / N);
  loft(push, ss.map((s) => { const c = curve(s); return top.map(([f, z]) => at(c, f, z)); }), 'dash', 0.26, true, HIDE, 1);
  sweep(K, ss.map((s) => { const c = curve(s); return [[0, 0], [-0.014, -0.006], [-0.022, -0.030], [-0.004, -0.058]].map(([f, z]) => at(c, f, z)); }), 'dash', 0.1, T.carbon);
  lightLine(K, ss.map((s) => { const c = curve(s); return at(c, -0.016, -0.004); }), 0.0028, al.rgb, lineK(0.85));
  lightLine(K, ss.slice(2, -2).map((s) => { const c = curve(s); return at(c, GT[0] + 0.02, GT[1] + 0.006); }), 0.0016, al.rgb, lineK(0.3));

  // The same line along each door, in the bead under the pull, so an alert reaches the whole cab.
  for (const x of [P.xCentre - P.halfW + 0.006, P.xCentre + P.halfW - 0.006]) lightLine(K, [[x, -0.40, -0.440], [x, 0.50, -0.440]], 0.0018, al.rgb, lineK(0.5));
  // ── THE BAND ──
  glassBand(K, curve, { h: DASH.h, lean: DASH.lean, segs: N, lit, light: al.rgb, lightK: lineK(1), substrate: T.screen });
  for (const sc of SCREENS) {
    const Pn = bandPanel(K, P, sc.x, PAGE_V, 0.012), up = reveal(boot, sc.boot);
    if (!lit || up <= 0) continue;
    if (up < 1) {                                       // the boot: a lit line sweeps up, the page behind it
      const y = lerp(-SCREEN_H, SCREEN_H, up);
      Pn.rect(-sc.w, -SCREEN_H, sc.w, y, T.screen, 0.3 * up, 0.001);
      Pn.rect(-sc.w, y - 0.002, sc.w, y + 0.002, G, 1, 0.0025);
      continue;
    }
    Pn.rect(-sc.w + 0.004, SCREEN_H - 0.0035, sc.w - 0.004, SCREEN_H - 0.0015, al.rgb, 0.85, 0.0018);
    if (sc.id === 'drive') drivePage(Pn, R, G);
    else if (sc.id === 'route') routePage(Pn, R, G);
    else if (sc.id === 'rig') rigPage(Pn, R, G);
    else sysPage(Pn, R, G);
  }
  // The clock and the maker's plate at the passenger's end.
  if (lit && R.hour != null && reveal(boot, 0.6) >= 1) {
    const Pn = bandPanel(K, P, 1.0, PAGE_V, 0.012), hh = Math.floor(R.hour) % 24, mm = Math.floor((R.hour % 1) * 60);
    Pn.digits(-0.07, -0.022, 0.044, String(hh).padStart(2, '0') + String(mm).padStart(2, '0'), G, false);
  }
  {
    const Pn = bandPanel(K, P, 1.34, 0.085, 0.006);
    Pn.rect(-0.115, -0.04, 0.115, 0.04, T.brass, 0.08, 0.002);
    Pn.rect(-0.108, -0.033, 0.108, 0.033, T.brassDk, 0.03, 0.0026);
    Pn.text('OSTREK', 0, 0.012, 0.0145, T.brass, 0.25, 0.0034);
    Pn.text('COURIER 2076', 0, -0.014, 0.012, T.brass, 0.2, 0.0034);
  }

  // ── THE KEYS ── A key sinks while pressed, its light eases with the switch, it brightens as the
  // hand comes over it, and a ring flashes when its state changes. Disabled: dark, no hotspot.
  for (const c of keyCells(live)) {
    const Kp = bandPanel(K, P, c.x, KEY_V, 0.004), id = c.key;
    const pressed = !!live && live.press === id, near = !!live && live.hover === id && c.enabled;
    const glow = eased('cr76:glow:' + id, c.on ? 1 : 0, 10), depth = eased('cr76:dip:' + id, pressed ? 0.0015 : 0.005, 30);
    const hand = eased('cr76:near:' + id, near ? 1 : 0, 14);
    const rgb = id === 'key' ? T.green : id === 'horn' ? T.amber : G;
    Kp.rect(-KEY_HW - 0.002, -KEY_HH - 0.002, KEY_HW + 0.002, KEY_HH + 0.002, T.tub, 0, 0.0005);
    Kp.rect(-KEY_HW - 0.002, KEY_HH + 0.0005, KEY_HW + 0.002, KEY_HH + 0.002, G, (lit ? 0.2 : 0) + hand * 0.8, 0.0012);
    Kp.stud(0, 0, KEY_HW, KEY_HH, depth, rgb.map((v, k) => lerp(T.keyOff[k], v, glow * 0.8)), glow * 0.85 + hand * 0.15, 0.0015);
    const ink = c.enabled ? (glow > 0.5 ? [10, 24, 22] : [214, 222, 220]) : [96, 102, 104];
    Kp.text(KEY_NAME[id] || id.toUpperCase(), 0, 0, 0.0105, ink, glow > 0.5 ? 0 : (lit ? 0.6 : 0.2), depth + 0.0025);
    const flash = pressPulse('cr76:key:' + id, !!c.on);
    if (flash > 0.02) Kp.rect(-KEY_HW - 0.005, -KEY_HH - 0.005, KEY_HW + 0.005, KEY_HH + 0.005, HALO, flash * 0.6, 0.0002);
  }

  if (lit && reveal(boot, 0.2) > 0) hud(K, R, G, warn, caution);

  // ── THE HOLOGRAM on the shelf, on a projector whose arc is the fuel left ──
  {
    const c = curve(sOf(xC - 0.06)), base = at(c, GT[0] + 0.055, GT[1] + 0.009);
    holoProjector(K, base, 0.05, 0.05, lit ? R.fuel : 0, R.fuel < 0.15 ? HOLO_RED : HOLO_LINE);
    if (lit && reveal(boot, 0.5) >= 1) holoRig(K, add(base, [0, 0, 0.075]), R, lit);
  }
  hotspotHalo(K, cr76Hotspots(P, live), live);
}
