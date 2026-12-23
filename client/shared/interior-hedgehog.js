// THE BRAKK HEDGEHOG'S SEAT: a rider on a hover bike, as geometry.
//
// The Hedgehog (docs/proposals/hover-bikes.md) has no cabin. You sit on the bike: the bike itself is
// its own mesh, drawn whole from the seat (cockpit.js asks windshield.js for seatModel 'body', with
// the saddle slid under the eye), and the rider's arms are in that mesh too, on the grips, drawn
// only from the seat (hoverbike-lib.mjs riderArms, `when: 'rider'`). They live there and not here
// because only the mesh knows exactly where its grips are.
//
// What this file adds is what the mesh can't: the HUD pod on the bar clamp, whose readings move.
// Every bike's seat is built the same way, so the pod and the profile are exported for the others
// (interior-swift.js): `bikeSeatProfile` with the bike's own pod, eye height and ink.
//
// Pure: no clock, no camera, no DOM. `live` arrives as an argument.
import { makeKit, TEXTURE, SHINY } from './interior-kit.js';
import { readings, driveWord, driveLights, fancyText } from './interior-hovercar-kit.js';
import { hudTint, hotspotHalo } from './interior-cockpit-kit.js';

// Metres about the eye: +x right, +y forward, +z up.
// ⚠ WHERE THE MESH IS, IN THESE METRES. The bike is drawn at its contact size and this at the seats' own metre
// (windshield.js SEAT_EYE_TILES / EYE_M), so a unit of the Hedgehog's mesh is 2.82 m here, not its true 2.78, and
// with hover-bikes.js seatSlide 0.01 and seatEye 0.087:  y = (f + 0.01) * 2.82,  z = h * 2.82 - 1.046.
// The crossbar is at y 0.324, z -0.266, and its lower edge is what the keys have to clear. Move the eye and both move.
const POD = { y: 0.5, z: -0.5, hw: 0.12, hh: 0.075, lean: 0.5 };   // the default pod, for a bike that names none
// The Hedgehog's own: a binnacle carried ahead of the bar on two brackets, all of it over the bar and none of it
// over the nose, so it reads against the bodywork and leaves the road alone.
const HEDGE_POD = { y: 0.4, z: -0.236, hw: 0.116, hh: 0.042, lean: 0.52, skin: 'brakk', stay: [0.324, -0.262] };
// Its keys are on a plate bolted to the riser just under the bar, square to the eye.
const HEDGE_KEYS = { y: 0.275, z: -0.2805, w: 0.066, skin: 'brakk' };
const EYE_M = 1.85;                                     // eye over the ground at rest: saddle plus a seated rider

const T = {
  pod: [30, 32, 36], bezel: [70, 74, 80], screen: [8, 12, 16], ink: [214, 232, 255], dim: [70, 90, 110],
  amber: [255, 176, 64], red: [235, 60, 48], cap: [150, 170, 190], track: [38, 48, 58],
  drab: [84, 90, 58], steel: [132, 136, 138],
  plate: [22, 24, 28], capInk: [18, 18, 22], start: [214, 58, 48], hover: [236, 196, 70], boost: [238, 84, 26],
};
TEXTURE.set(T.pod, 'cast'); TEXTURE.set(T.bezel, 'brushed'); TEXTURE.set(T.drab, 'paint'); TEXTURE.set(T.steel, 'brushed');
SHINY.set(T.steel, { spec: 0.35, pow: 20 }); SHINY.set(T.drab, { spec: 0.12, pow: 14 });

// ── THE KEYS: START, HOVER and BOOST, the hover cars' own (cockpit.js 'ck:master', 'ck:hover',
// 'ck:boost'), so a click from the seat does what I, K and Space do. Three controls told apart three ways
// at once: by shape (a round push button, a pill, an arrow pointing ahead), by colour (red, cyan, orange)
// and by the symbol on each (power, up and down, forward), with the name under each.
// The console is the bike's own: `keys` puts it (`y`, `z` its centre in eye metres, `w` its half-width,
// which sizes everything on it), turns it (`up`, the angle its face rises ahead; unset, square to the eye)
// and dresses it (`skin`: 'corvane', a carbon pod moulded onto the tank with a smoked face and the maker's
// light line round it; 'brakk', a bolted gunmetal plate with chunky caps, a guard round START and hazard
// stripes round BOOST), the names in the maker's face (the Merlin's Michroma, the Wolverine's Alfa Slab).
// `skin` can also be a table of its own (interior-courser.js): `flush` keys, with `rim` a metal frame in place of
// the light line and `glyph` one dark ink for the symbols on a pale cap.
// Unset, it's a Brakk plate on the pod's stem, under the pod.
const BIKE_KEYS = [['master', 'START'], ['hover', 'HOVER'], ['boost', 'BOOST']];
const KEY_RGB = { master: [235, 50, 44], hover: [60, 214, 232], boost: [255, 96, 20] };
const SKINS = {
  corvane: { flush: true, font: 'michroma', housing: [15, 15, 18], face: [14, 14, 18], cap: [30, 30, 34], label: [206, 208, 220], ramp: [0, -0.09, -0.045] },
  brakk: { font: 'alfaslab', housing: [52, 56, 36], face: [28, 30, 28], cap: null, label: [226, 228, 214], bolt: [150, 152, 150], hazard: [212, 164, 34] },
};
TEXTURE.set(SKINS.corvane.housing, 'carbon'); SHINY.set(SKINS.corvane.housing, { spec: 0.5, pow: 50, coat: 0.4 });
TEXTURE.set(SKINS.corvane.cap, 'rubber'); TEXTURE.set(SKINS.brakk.housing, 'paint'); TEXTURE.set(SKINS.brakk.face, 'plastic');
TEXTURE.set(SKINS.brakk.bolt, 'brushed'); TEXTURE.set(SKINS.brakk.hazard, 'paint');
function keyConsole(pod, keys) {
  const C = keys || { y: pod.y - 0.03, z: pod.z - 0.16, w: 0.125, skin: 'brakk' };
  const d = Math.hypot(C.y, C.z), w = C.w;
  const u = C.up != null ? [0, Math.cos(C.up), Math.sin(C.up)] : [0, -C.z / d, C.y / d];
  return {
    o: [0, C.y, C.z], u, w, ph: w * 0.44, sk: typeof C.skin === 'object' ? C.skin : SKINS[C.skin] || SKINS.brakk, depth: C.depth ?? w * 0.3,
    keys: BIKE_KEYS.map(([id, name], i) => ({ id: 'ck:' + id, key: id, name, a: (i - 1) * w * 0.62, b: w * 0.07,
      r: w * (id === 'master' ? 0.19 : id === 'hover' ? 0.24 : 0.25) })),
  };
}
// Outlines in the panel's coordinates, about (ca, cb), sized by the console's w.
const octagon = (hw, hh, c) => [[-hw + c, -hh], [hw - c, -hh], [hw, -hh + c], [hw, hh - c], [hw - c, hh], [-hw + c, hh], [-hw, hh - c], [-hw, -hh + c]];
const pill = (ca, cb, hw, hh, n = 6) => {
  const r = hh, out = [];
  for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 + (i / n) * Math.PI; out.push([ca + hw - r + Math.cos(t) * r, cb + Math.sin(t) * r]); }
  for (let i = 0; i <= n; i++) { const t = Math.PI / 2 + (i / n) * Math.PI; out.push([ca - hw + r + Math.cos(t) * r, cb + Math.sin(t) * r]); }
  return out;
};
const arrow = (ca, cb, w) => [[-0.24, -0.17], [0.24, -0.17], [0.24, 0.07], [0, 0.24], [-0.24, 0.07]].map(([x, y]) => [ca + x * w, cb + y * w]);
// A chevron, apex up (dir 1) or down (-1), as two strokes from the apex.
function chevron(Pn, ca, cb, s, h, dir, th, rgb, emis, l) {
  const ay = cb + h * dir, len = Math.hypot(s, 2 * h);
  for (const sx of [-1, 1]) Pn.spoke(ca, ay, Math.atan2(-2 * h * dir, sx * s), 0, len, th, rgb, emis, l);
}
// The symbol on each key, in its colour, lit with it.
function glyph(Pn, k, w0, rgb, emis, l) {
  const { a, b } = k, w = w0 * 1.35, th = w * 0.022;
  if (k.key === 'master') {
    // Power: a ring broken at the top, and the bar through the break.
    Pn.annulus(a, b, w * 0.062, w * 0.062 + th * 1.6, rgb, emis, l, 16, Math.PI / 2 + 0.6, Math.PI / 2 - 0.6 + Math.PI * 2);
    Pn.spoke(a, b, Math.PI / 2, w * 0.005, w * 0.085, th * 0.8, rgb, emis, l);
  } else if (k.key === 'hover') {
    // Up and down: lift off, set down.
    chevron(Pn, a, b + w * 0.05, w * 0.07, w * 0.028, 1, th * 0.8, rgb, emis, l);
    chevron(Pn, a, b - w * 0.05, w * 0.07, w * 0.028, -1, th * 0.8, rgb, emis, l);
  } else {
    // Forward: two chevrons pointing ahead, up the arrow.
    chevron(Pn, a, b - w * 0.04, w * 0.09, w * 0.035, 1, th, rgb, emis, l);
    chevron(Pn, a, b + w * 0.05, w * 0.09, w * 0.035, 1, th, rgb, emis, l);
  }
}
function bikeKeys(K, live, pod, keys, ink) {
  const R = readings(live), on = R.powered, L = driveLights(R, live), S = keyConsole(pod, keys), sk = S.sk, w = S.w;
  const n = norm3(cross3([1, 0, 0], S.u)), toEye = dot3(n, S.o) > 0 ? n.map((v) => -v) : n;
  // The housing behind the face, sunk into the bike, and the face on it.
  K.obox(add(S.o, toEye.map((v) => v * -S.depth)), [1, 0, 0], S.u, toEye, w + 0.01, S.ph + 0.01, S.depth, 'dash', 0.35, sk.housing, 0);
  // A moulded console (`ramp`) slopes from the face's back edge down and back into the bike, so it reads as
  // part of the bodywork rather than a box stood on it.
  if (sk.ramp) {
    const hw = w + 0.01, back = add(S.o, S.u.map((v) => v * -(S.ph + 0.01))), d = sk.ramp;
    for (const sx of [-1, 1]) {
      const top = add(back, [sx * hw, 0, 0]), end = add(top, d), foot = add(top, [0, 0, -S.depth * 2]);
      K.face(sx < 0 ? [top, foot, end] : [top, end, foot], [sx, 0, 0], 'dash', 0.35, sk.housing, 0);
    }
    const a = add(back, [-hw, 0, 0]), b = add(back, [hw, 0, 0]);
    K.face([a, b, add(b, d), add(a, d)], norm3(cross3([1, 0, 0], d)).map((v, i, n) => (n[2] < 0 ? -v : v)), 'dash', 0.35, sk.housing, 0);
  }
  const Pn = K.panel(S.o, [1, 0, 0], S.u, 'dash', 0.3);
  if (sk.flush) {
    // A smoked face inset in the paint, the maker's light line round it.
    Pn.plate(octagon(w + 0.004, S.ph + 0.004, w * 0.2), sk.rim || (on ? ink : ink.map((v) => v * 0.25)), sk.rim ? 0.05 : on ? 0.9 : 0, 0.0008);
    Pn.plate(octagon(w, S.ph, w * 0.19), sk.face, 0, 0.0016);
  } else {
    Pn.rect(-w, -S.ph, w, S.ph, sk.face, 0, 0.0012);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const ca = x * (w - w * 0.07), cb = y * (S.ph - w * 0.07);
      Pn.disc(ca, cb, w * 0.034, sk.bolt, 0.05, 0.003, 6);
      Pn.spoke(ca, cb, Math.PI / 4, -w * 0.03, w * 0.03, w * 0.006, sk.face, 0, 0.0034);
    }
  }
  for (const k of S.keys) {
    const lit = k.key === 'master' ? (on ? 1 : 0) : on ? L[k.key] || 0 : 0;
    const pressed = !!live && live.press === k.id, hov = !!live && live.hover === k.id;
    const col = KEY_RGB[k.key], glow = Math.max(lit, hov ? 0.55 : 0);
    const lift = (pressed ? 0.004 : 0.009) * (w / 0.15), capL = lift + 0.0006, top = lift + 0.0012;
    const dim = (c, f) => c.map((v) => v * f);
    if (sk.flush) {
      // Dark caps; the key's colour is its light: a ring or outline lit round it and the symbol on it. START is a
      // push button; HOVER and BOOST are flush glass keys that sink a hair when pressed.
      if (k.key === 'master') {
        Pn.disc(k.a, k.b, k.r, [6, 6, 8], 0, 0.002, 20);
        Pn.annulus(k.a, k.b, k.r * 0.86, k.r, col, on ? 0.25 + 0.75 * glow : 0.05, 0.0024, 24);
        K.rod(Pn.pt(k.a, k.b, 0.002), Pn.pt(k.a, k.b, lift), k.r * 0.82, 'dash', 0.4, sk.cap, 0, 18);
      } else {
        const out = k.key === 'hover' ? pill(k.a, k.b, k.r + w * 0.02, w * 0.17) : arrow(k.a, k.b, w * 1.08);
        Pn.plate(out, on ? dim(col, 0.35 + 0.65 * glow) : dim(col, 0.2), on ? 0.2 + 0.8 * glow : 0, 0.0024);
        const capPts = k.key === 'hover' ? pill(k.a, k.b, k.r, w * 0.15) : arrow(k.a, k.b, w);
        Pn.plate(capPts, sk.cap, 0, pressed ? 0.0028 : 0.0036);
      }
      glyph(Pn, k, w, sk.glyph || (on ? dim(col, 0.55 + 0.45 * glow) : dim(col, 0.35)), sk.glyph ? 0 : on ? 0.35 + 0.65 * glow : 0, k.key === 'master' ? top : (pressed ? 0.0034 : 0.0042));
      fancyText(Pn, k.name, k.a, -S.ph + w * 0.12, w * 0.085, on ? sk.label : dim(sk.label, 0.55), on ? 0.35 : 0, 0.0022, sk.font, w * 0.5);
    } else {
      // Chunky coloured caps with the symbol in black, START in a hazard-yellow guard, BOOST in hazard stripes.
      const cap = dim(col, 0.55);   // one colour lit or not, or a lit orange clips to yellow: the lamp says it's on
      if (k.key === 'master') {
        K.torus(Pn.pt(k.a, k.b, 0.006), [1, 0, 0], S.u, k.r * 1.06, w * 0.035, 16, 'dash', 0.4, sk.hazard, 0);
        K.rod(Pn.pt(k.a, k.b, 0.002), Pn.pt(k.a, k.b, lift), k.r * 0.8, 'dash', 0.4, cap, 0, 16);
      } else {
        if (k.key === 'boost') hazardFrame(Pn, k.a, k.b, w * 0.31, w * 0.27, w * 0.035, sk.hazard, [20, 20, 22], 0.0022);
        const capPts = k.key === 'hover' ? pill(k.a, k.b, k.r, w * 0.15) : arrow(k.a, k.b, w);
        Pn.stud(k.a, k.b, k.key === 'hover' ? k.r * 0.9 : w * 0.22, w * 0.13, lift - 0.003, [24, 24, 26], 0, 0.003);
        Pn.plate(capPts, cap, 0, capL);
      }
      glyph(Pn, k, w, [16, 16, 18], 0, top);
      // A lamp over each key, in the bike's ink, when it's on.
      Pn.rect(k.a - w * 0.06, S.ph - w * 0.115, k.a + w * 0.06, S.ph - w * 0.085, lit > 0.02 ? ink : [50, 54, 50], lit, 0.0022);
      fancyText(Pn, k.name, k.a, -S.ph + w * 0.12, w * 0.095, sk.label, on ? 0.2 : 0, 0.0022, sk.font, w * 0.5);
    }
    // BOOST's heat: a bar under its key, amber, then red past three quarters.
    if (k.key === 'boost' && L.heat > 0.01) {
      const y = k.b - w * 0.215, x0 = k.a - w * 0.22;
      Pn.rect(x0, y - w * 0.012, x0 + w * 0.44 * L.heat, y + w * 0.012, L.hot ? T.red : T.amber, on ? 0.9 : 0.2, 0.0036);
    }
  }
  hotspotHalo(K, bikeKeyHotspots(pod, keys), live);
}
// Hazard stripes round a box: alternate yellow and black slanted blocks along the top and bottom, solid sides.
function hazardFrame(Pn, ca, cb, hw, hh, bw, yel, blk, l) {
  Pn.rect(ca - hw, cb - hh, ca - hw + bw, cb + hh, yel, 0, l);
  Pn.rect(ca + hw - bw, cb - hh, ca + hw, cb + hh, yel, 0, l);
  const n = 6, step = (2 * hw - 2 * bw) / n;
  for (const [y0, y1] of [[cb + hh - bw, cb + hh], [cb - hh, cb - hh + bw]]) {
    for (let i = 0; i < n; i++) {
      const x0 = ca - hw + bw + i * step, sl = bw * 0.6;
      Pn.plate([[x0, y0], [x0 + step, y0], [x0 + step + (i < n - 1 ? sl : 0), y1], [x0 + (i ? sl : 0), y1]], i % 2 ? blk : yel, 0, l);
    }
  }
}
function bikeKeyHotspots(pod, keys) {
  const S = keyConsole(pod, keys), Pn = makeKit(() => {}).panel(S.o, [1, 0, 0], S.u, 'dash', 0.3);
  return S.keys.map((k) => ({ id: k.id, p: Pn.pt(k.a, k.b, 0.009 * (S.w / 0.15)), r: k.r, kind: 'click' }));
}
const cross3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot3 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm3 = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// The pod: a small dark box on the clamp, its screen leaned back toward the rider. `P` is the pod's
// place and size (POD's keys); `own` the maker's ink; with `box` false only the screen is drawn, on a pod
// the bike's mesh already has.
export function bikePod(K, live, P = POD, own = T.ink, box = true) {
  const R = readings(live), on = R.powered;
  // The maker's colour, unless the rider has picked a HUD colour (HUD_TINTS).
  const ink = !on ? T.dim : live.hudTint ? hudTint(live.hudTint) : own;
  const c = Math.cos(P.lean), sn = Math.sin(P.lean);
  const o = [0, P.y, P.z];
  // `lean` tips a maker's binnacle back, its face up at the rider; the plain pod below leans the other way, as it always has.
  if (P.skin) { binnacle(K, K.panel(o, [1, 0, 0], [0, sn, c], 'dash', 0.3), P, R, ink, on); return; }
  const Pn = K.panel(o, [1, 0, 0], [0, -sn, c], 'dash', 0.3);
  if (box) {
    Pn.rect(-P.hw - 0.012, -P.hh - 0.012, P.hw + 0.012, P.hh + 0.012, T.pod, 0, 0);
    Pn.rect(-P.hw - 0.004, -P.hh - 0.004, P.hw + 0.004, P.hh + 0.004, T.bezel, 0.05, 0.002);
  }
  Pn.rect(-P.hw, -P.hh, P.hw, P.hh, T.screen, on ? 0.3 : 0, 0.003);
  // The body behind it, down to the clamp.
  if (box) K.rod(add(o, [0, 0.02, -0.06]), add(o, [0, 0.03, -0.01]), 0.03, 'dash', 0.2, T.pod, 0, 8);
  if (!on) return;
  // The readings scale with the screen (the Hedgehog's is the size they were set at), and the lettering by
  // P.text over that, for a screen further from the eye (cockpit-lettering.md rule 4).
  const k = Math.min(P.hw / POD.hw, P.hh / POD.hh), t = k * (P.text || 1);
  // Speed, big, in the middle; altitude and heading small either side; the word for the mode on top.
  // Every label at least 20 arcmin from the eye (cockpit-lettering.md rule 4): 0.016 m at this distance.
  Pn.digits(-0.07 * k, -0.02 * k, 0.048 * k, String(Math.round(R.ias)).padStart(3, ' '), ink, false);
  Pn.text('KT', 0.085 * k, 0.002 * k, 0.016 * t, ink, 1, 0.005);
  Pn.text(`${Math.round(R.alt)} FT`, -0.05 * k, -0.054 * k, 0.018 * t, ink, 1, 0.005);
  Pn.text(String(Math.round(((R.hdg % 360) + 360) % 360)).padStart(3, '0'), 0.07 * k, -0.054 * k, 0.018 * t, ink, 1, 0.005);
  const word = driveWord(R);
  if (word) Pn.text(word, 0, 0.05 * k, 0.016 * t, ink, 1, 0.005);
  // Charge and hull, two thin bars down the edges; each goes amber, then red, as it runs low.
  const tone = (f) => (f < 0.15 ? T.red : f < 0.35 ? T.amber : ink);
  for (const [x, f] of [[-P.hw + 0.008, R.fuel], [P.hw - 0.008, R.hull]]) {
    Pn.rect(x - 0.003, -P.hh + 0.008, x + 0.003, P.hh - 0.008, T.dim, 0.2, 0.004);
    Pn.rect(x - 0.003, -P.hh + 0.008, x + 0.003, -P.hh + 0.008 + (P.hh * 2 - 0.016) * f, tone(f), 1, 0.005);
  }
}

// ── A MAKER'S BINNACLE (`P.skin`) ────────────────────────────────────────────────────────────────────────
// A wide display in a housing of the maker's own: Brakk's is drab plate with a rolled hood, bolts and two stays to
// the bar (`P.stay`, the bar's y and z); Corvane's is a carbon shell with a thin light line, on the pod the mesh has.
// The speed is the big number, the mode, height and heading are a column beside it, and charge and hull are the bars
// at the two ends, each with its name under it.
function binnacle(K, Pn, P, R, ink, on) {
  const { hw: W, hh: H } = P, m = H * 0.2, brakk = P.skin === 'brakk';
  const shell = brakk ? T.drab : SKINS.corvane.housing;
  K.obox(Pn.pt(0, 0, -H * 0.42), Pn.r, Pn.u, Pn.n, W + m, H + m, H * 0.4, 'dash', 0.3, shell, 0);
  if (brakk) {
    // The hood: a lip over the top edge that keeps the sun off the glass, and a cheek down each side.
    Pn.stud(0, H + m * 0.75, W + m, m * 0.25, H * 0.34, shell, 0, 0);
    for (const s of [-1, 1]) Pn.stud(s * (W + m * 0.8), m * 0.2, m * 0.2, H + m * 0.6, H * 0.2, shell, 0, 0);
    for (const x of [-0.94, -0.32, 0.32, 0.94]) Pn.disc(x * W, -H - m * 0.55, m * 0.27, T.steel, 0.05, 0.001, 6);
  } else {
    Pn.plate(octagon(W + m * 0.45, H + m * 0.45, m * 1.1), on ? ink : ink.map((v) => v * 0.25), on ? 0.9 : 0, 0.0008);
  }
  Pn.plate(octagon(W + m * 0.2, H + m * 0.2, m), T.pod, 0, 0.0014);
  Pn.plate(octagon(W, H, m * 0.8), T.screen, on ? 0.3 : 0, 0.002);
  if (P.stay) {
    for (const s of [-1, 1]) {
      const x = s * W * 0.62, a = Pn.pt(x, -H * 0.55, -H * 0.8), b = [x, P.stay[0], P.stay[1]];
      K.rod(a, b, 0.0075, 'dash', 0.2, T.steel, 0.02, 8);
      // Its clamp round the bar, and the bolt in the clamp.
      K.obox(b, [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.008, 0.0225, 0.0225, 'dash', 0.25, T.bezel, 0);
      K.rod([x, b[1] - 0.0225, b[2]], [x, b[1] - 0.026, b[2]], 0.0055, 'dash', 0.3, T.steel, 0.02, 6);
    }
  }
  if (!on) return;
  const tone = (f) => (f < 0.15 ? T.red : f < 0.35 ? T.amber : ink), font = SKINS[P.skin].font;
  // The number and its unit, right-aligned so a rising speed doesn't slide.
  const dh = H * 0.98, dw = 3 * dh * 0.7 - dh * 0.18, dx = -W * 0.76;
  Pn.digits(dx, -H * 0.24, dh, String(Math.round(R.ias)).padStart(3, ' '), ink, false);
  Pn.text('KT', dx + dw * 0.5, -H * 0.62, H * 0.3, T.cap, 1, 0.005);
  // The column: the mode over its rule, then height and heading, name on the left and number on the right.
  const x0 = W * 0.08, x1 = W * 0.72, xm = (x0 + x1) / 2;
  fancyText(Pn, driveWord(R) || 'READY', xm, H * 0.62, H * 0.3, ink, 1, 0.005, font, x1 - x0);
  Pn.rect(x0, H * 0.33, x1, H * 0.36, ink, 0.6, 0.004);
  const row = (name, val, b) => {
    fancyText(Pn, name, x0, b, H * 0.27, T.cap, 0.9, 0.005, null, W * 0.25, 'l');
    fancyText(Pn, val, x1, b, H * 0.33, ink, 1, 0.005, null, W * 0.34, 'r');
  };
  row('FT', String(Math.round(R.alt)), H * 0.06);
  row('HDG', String(Math.round(((R.hdg % 360) + 360) % 360)).padStart(3, '0'), -H * 0.42);
  for (const [s, f, name] of [[-1, R.fuel, 'CHG'], [1, R.hull, 'HULL']]) {
    const x = s * W * 0.875, bw = W * 0.032, b0 = -H * 0.45, b1 = H * 0.76;
    Pn.rect(x - bw, b0, x + bw, b1, T.track, 0.25, 0.004);
    Pn.rect(x - bw, b0, x + bw, b0 + (b1 - b0) * f, tone(f), 1, 0.005);
    Pn.text(name, x, -H * 0.68, H * 0.21, T.cap, 0.9, 0.005);
  }
}

function add(a, b) { return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }

// A bike's seat: `label`, its pod (POD's keys), the eye over the ground at rest `eyeM`, the maker's ink and
// whether the pod's box is drawn here (`box` false where the mesh has its own). `gauges(K, live, ink)` draws the
// bike's own instruments in place of the pod's readings.
export function bikeSeatProfile({ label, pod = POD, eyeM = EYE_M, ink = T.ink, box = true, keys = null, gauges = null }) {
  return {
    label,
    xCentre: 0, halfW: 0.7,
    floor: -eyeM, roof: 0.3, front: 1.2, back: -0.6,
    // Open: there is nothing overhead or round you but the weather.
    roofGlass: [-0.6, 1.2],
    dashY: pod.y, dashZ: pod.z, headerZ: 0.3, pillarW: 0,
    winY: [-0.6, 1.2], winZ: [pod.z, 0.3],
    seatZ: -0.78, seatHalf: 0.18, seatY: [-0.5, -0.05], backZ: -0.6,
    seats: 1, centrePost: 0,
    // The seat is the bike's own mesh (seatModel 'body'): the shell gate holds it to the open-air rules only.
    onModel: true,
    eyeM,
    normalLit: true,
    floods: [{ p: [0, pod.y, pod.z + 0.05], r: 0.35 }],
    room: (P, live, push) => { const K = makeKit(push); if (gauges) gauges(K, live || {}, ink); else bikePod(K, live || {}, pod, ink, box); bikeKeys(K, live || {}, pod, keys, ink); },
    hotspots() { return bikeKeyHotspots(pod, keys); },
  };
}

export const hedgehogProfile = () => bikeSeatProfile({ label: 'Brakk Hedgehog', pod: HEDGE_POD, keys: HEDGE_KEYS });
