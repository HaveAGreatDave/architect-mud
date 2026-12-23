// THE MULE'S FLIGHT DECK: a DHC-6 Twin Otter, side by side, the pilot in the left seat.
//
// The Mule is a freighter that lands on gravel, and its cockpit is a working room: grey lining, a
// black glareshield, olive webbing, worn tan seats, and a wall of round dials. Four things make it
// a Twin Otter and not a big Cessna, and every one of them is modelled:
//   · six engine levers in pairs, POWER, PROP and FUEL, with the flap lever beside them and the
//     elevator trim wheel on the quadrant's cheek. ⚠ A REAL OTTER HANGS THEM FROM THE ROOF, and
//     this one did: over your head they were half off the frame and stood in the windscreen, so the
//     quadrant is on a pedestal under the engine column, where every lever is in the view ahead
//     (scripts/shapes/cockpit-forward.mjs). What's left in the roof is breakers and the dome lamp;
//   · the engine instruments are a centre column of PAIRS, left engine and right: torque, prop
//     rpm, T5, Ng and fuel flow, with the oil gauges under them;
//   · the control wheels are on columns that come up out of the FLOOR, not out of the panel;
//   · the windscreen is a two-pane V with a centre post, wrapped round the corners into side panes,
//     and behind it each pilot has a crew door with a big window in it.
// Behind you it is a freighter: a bulkhead with an opening cut in it, a cargo net across the
// opening, and crates strapped down in the cabin.
//
// Sources read for this (layout, dimensions, the overhead quadrant):
//   https://en.wikipedia.org/wiki/De_Havilland_Canada_DHC-6_Twin_Otter  (15.77 m long, crew 1-2)
//   https://www.airliners.net/forum/viewtopic.php?t=728043  ("DHC-6 Twin Otter 'Overhead' Throttles?";
//     search summary: power, prop and fuel levers and the flaps are overhead, cables run short to the wing)
//   https://dehavilland.com/wp-content/uploads/2025/03/DHC_Twin_Otter_300-G_WHEELS_Spec_Sheet_v1_DIGITAL.pdf
//     (cabin 1.50 m high, 1.75 m wide, via search summary)
//   https://manuals.aerosoft.com/files/Manual_Aerosoft-Aircraft-Twin-Otter_MSFS_eng.pdf  (fetched; the
//     PDF did not parse to text here, so nothing below leans on it for a number)
// Photos held against (Wikimedia Commons, 2026-10-26):
//   File:Cockpit-TwinOtter.jpg  (the centre column of engine pairs, the fire panel and its T-handles)
//   File:TwinOtter_Lukla_Cockpit.jpg  (the overhead quadrant in use, the columns out of the floor)
//   ⚠ The real panel is a light grey; this one stays dark because every label here is light ink
//   on a dark board (docs/reference/cockpit-lettering.md rule 5). Repainting it means re-inking it.
//
// ── ⚠ THE ROOM IS THE EXTERIOR'S FUSELAGE, NEVER A SECOND DESCRIPTION OF IT ──
//
// `buildFixedWing` (aircraft3d.js) lofts the Mule's hull as a 12-gon ring per station, super-
// ellipsed toward a box by `boxy`, the roof brought down hard ahead of `bodyTube` by `noseVTaper`,
// and the flight-deck glass is simply the listed upper facets between `glaze.f0` and `glaze.f1`
// (the whole upper half ahead of `wsF`, the side band k0/k5 behind it). This file reads the SAME
// row (`FW_ROWS.prop`) through the same ring formula, walks the exterior's OWN station list, and
// cuts the windows by the exterior's own glazing rule. Edit the row and the room follows. The gate
// (scripts/shapes/cockpit-mule.mjs) builds the real exterior mesh and holds the holes against it.
//
// ⚠ ONE SCALE: metres per model unit = 15.77 m (Series 300 length) / (noseF − tailF). The row is
// 1.92 units long, so 8.21 m a unit. That makes the exterior's cabin 2.1 m wide and 2.2 m tall
// outside, where the real one is 1.75 × 1.50 inside: the stylised hull is fat for its length, and
// the room is honest to the HULL rather than to the brochure. Seats, wheels, dials and levers are
// a PERSON and are authored in honest metres.
//
// ⚠ THE EXTERIOR IS A 12-GON AND THE ROOM IS TOO. The side glass is facet k0/k5, which runs from
// the section's middle up to 30° round the ring, so the window top sits only a hand above the eye.
// That is what the hull says; a taller window here would be a hole in solid skin outside.
//
// Frame: metres, the eye at the origin, +x right, +y forward, +z up. The centreline is `xCentre`
// to the right of the eye; the co-pilot sits at 2·xCentre.
import { nightAt } from './sky-keys.js';
import { makeKit, C, clamp, lerp, pedal, SHINY, PANE, TEXTURE, xfTurn } from './interior-kit.js';
import { contactShadow, facingPanel, hotspotHalo, panelGps, gpsHotspot } from './interior-cockpit-kit.js';
import { FW_ROWS } from './vehicle-models.js';

const TAU = Math.PI * 2;
const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// ── THE ONE SCALE AND THE EYE ────────────────────────────────────────────────
export const MULE_REAL_LENGTH_M = 15.77;
// Where the pilot's eye is, in exterior units: station f (fore), g (right +), h (up). Beside the
// crew-door window (f 0.48–0.62), 0.45 m left of the centreline, high enough that the straight-
// ahead line leaves through the windscreen before the roof comes down over the nose.
export const MULE_EYE = [0.55, -0.055, 0.08];

// ── THE STYLE ────────────────────────────────────────────────────────────────
// A working freighter, and the Otter's own: grey lining, a black crackle glareshield, tan seats.
const T = {
  lining: [104, 107, 103], headliner: [160, 158, 150], noseTop: [150, 154, 156], liningDk: [84, 87, 85], rib: [78, 81, 80], floor: [44, 46, 44], mat: [30, 31, 30],
  panel: [84, 93, 94], panelDk: [44, 49, 51], shield: [30, 31, 33], stack: [22, 23, 26],
  bezel: [116, 120, 126], placard: [214, 212, 204], column: [88, 92, 94], yoke: [40, 40, 43], grip: [48, 40, 34],
  quad: [72, 80, 82], quadDk: [42, 46, 49], lever: [156, 160, 166], visor: [112, 106, 94], webbing: [118, 104, 58], seat: [138, 108, 74], seatDk: [112, 86, 58],
  harness: [58, 66, 48], buckle: [178, 182, 188], cargo: [124, 96, 60], cargoDk: [96, 72, 44], strap: [196, 150, 40],
  cowl: [50, 52, 53], cowlDk: [44, 46, 47], frame: [92, 96, 95], seal: [26, 26, 28], nose: [18, 18, 20], bulk: [84, 86, 86], dark: [20, 20, 22],
  lcd: [110, 236, 150], lcdBg: [10, 22, 16], amber: [255, 176, 64], red: [236, 60, 48], post: [255, 150, 110],
  knobPwr: [46, 47, 50], knobProp: [46, 86, 168], knobFuel: [186, 44, 38], knobFlap: [220, 218, 210],
};
SHINY.set(T.buckle, { spec: 0.8, pow: 24 });
SHINY.set(T.lever, { spec: 0.6, pow: 26 });
// Surface texture, by colour identity. Lamps, dial faces, screens and glass are left out on purpose.
for (const [k, tex] of Object.entries({
  lining: 'fabric', liningDk: 'fabric', headliner: 'headliner', noseTop: 'paint', rib: 'paint', floor: 'cast', mat: 'rubber', panel: 'paint', panelDk: 'paint',
  shield: 'plastic', stack: 'plastic', column: 'paint', yoke: 'plastic', quad: 'paint', quadDk: 'paint', grip: 'leather', lever: 'brushed', visor: 'leather', knobPwr: 'plastic', knobProp: 'plastic', knobFuel: 'plastic', knobFlap: 'plastic',
  webbing: 'fabric', seat: 'fabric', seatDk: 'fabric', harness: 'fabric', buckle: 'brushed', cargo: 'wood',
  cargoDk: 'wood', strap: 'fabric', cowl: 'rubber', cowlDk: 'rubber', frame: 'paint', seal: 'rubber',
  nose: 'paint', bulk: 'paint', placard: 'paint', bezel: 'cast',
})) TEXTURE.set(T[k], tex);
TEXTURE.set(C.chrome, 'brushed'); TEXTURE.set(C.steel, 'brushed'); TEXTURE.set(C.grip, 'rubber');
SHINY.set(T.shield, { spec: 0.12, pow: 8 });
SHINY.set(C.chrome, { spec: 0.8, pow: 22, ramp: [[60, 64, 70], [232, 236, 240]], glint: 0.3, albedo: [236, 238, 242], envK: 0.85 });
// The glass over a dial catches a crescent of window light.
const DIAL_GLINT = [255, 252, 245];
PANE.set(DIAL_GLINT, 0.18);

// ── THE EXTERIOR'S RING, AS buildFixedWing LOFTS IT ─────────────────────────
//
// ⚠ THE SAME FORMULA, OFF THE SAME ROW, at detail 1 with `sides` 12. The gate builds the actual
// exterior mesh and compares, so a change to the builder that this misses is a red gate, not a
// room quietly out of step with its hull.
function hullOf(p) {
  const sides = p.sides || 12, tube = p.bodyTube || 0, noseK = p.noseBlunt || 2.4, cowl = p.noseCowl || 0;
  const se = 1 - (p.boxy || 0) * 0.55;
  const czAt = (f) => {
    if (f < 0) return (p.tailUp ?? 0.05) * (f / p.tailF);
    const u = Math.min(1, f / p.noseF);
    const t = tube ? Math.max(0, (u - tube) / (1 - tube)) : u;
    return (p.noseZ ?? 0.02) * Math.pow(t, p.noseDroopK ?? 1);
  };
  const radAt = (f) => {
    let u = Math.min(1, Math.abs(f >= 0 ? f / p.noseF : f / p.tailF));
    u = u <= tube ? 0 : (u - tube) / (1 - tube);
    if (f >= 0) { const s = Math.pow(Math.max(0, 1 - Math.pow(u, noseK)), 1 / noseK); return cowl + (1 - cowl) * s; }
    return Math.pow(1 - u, 0.8);
  };
  const vFloor = p.noseVFloor || 0;
  const radVAt = (f) => {
    const rH = radAt(f);
    if (!(p.noseVTaper && f > 0)) return rH;
    const u = Math.min(1, f / p.noseF), t = u <= tube ? 0 : (u - tube) / (1 - tube);
    return rH * (vFloor + (1 - vFloor) * Math.pow(1 - t, p.noseVTaper));
  };
  // [g, h] round the ring, k 0 at the starboard mid-side, counter-clockwise over the crown.
  const ring = (f) => {
    const rW = radAt(f), rH = radVAt(f), cz = czAt(f), out = [];
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * TAU, ca = Math.cos(a), sa = Math.sin(a);
      out.push([Math.sign(ca) * Math.pow(Math.abs(ca), se) * p.fr * rW, cz + Math.sign(sa) * Math.pow(Math.abs(sa), se) * p.fv * rH]);
    }
    return out;
  };
  // The exterior's own station list (detail 1), which is where its glass starts and stops.
  let st = [p.noseF, p.noseF * 0.66, p.noseF * 0.33, 0, p.tailF * 0.35, p.tailF * 0.7, p.tailF];
  if (p.extraF) {
    const keep = st.filter((f) => f === p.noseF || f === p.tailF || !p.extraF.some((e) => Math.abs(e - f) < 0.03));
    st = [...keep, ...p.extraF].sort((a, b) => b - a);
  }
  const GZ = p.glaze;
  // Is facet k glazed in the exterior bay that contains station fm?
  const glazed = (fm, k) => {
    if (!GZ) return false;
    for (let i = 0; i < st.length - 1; i++) {
      const fA = st[i], fB = st[i + 1];
      if (fm > fA || fm < fB) continue;
      if (!(fB > GZ.f1 - 1e-6 && fA < GZ.f0 + 1e-6)) return false;
      const ks = GZ.wsKs && fA >= GZ.wsF - 1e-6 ? GZ.wsKs : GZ.ks;
      return ks.includes(k);
    }
    return false;
  };
  return { sides, ring, czAt, stations: st, glazed, GZ };
}

// The ring pulled in by `w` units: each vertex along its two edges' mean outward normal.
function insetRing(R, w) {
  const n = R.length, out = [];
  const en = (i) => { const a = R[i], b = R[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [dy / l, -dx / l]; };
  for (let i = 0; i < n; i++) {
    const n1 = en((i - 1 + n) % n), n2 = en(i), d = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    out.push([R[i][0] - w * (n1[0] + n2[0]) / d, R[i][1] - w * (n1[1] + n2[1]) / d]);
  }
  return out;
}

// Keep the part of a convex polygon where s(q) ≥ 0.
function clipHalf(poly, s) {
  const out = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], sa = s(a), sb = s(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) { const t = sa / (sa - sb); out.push(add(a, mul(sub(b, a), t))); }
  }
  return out;
}

// ── THE PROFILE ──────────────────────────────────────────────────────────────
let PROFILE = null;
export function muleProfile(row = FW_ROWS.prop) {
  if (row === FW_ROWS.prop && PROFILE) return PROFILE;
  const p = row, Hl = hullOf(p);
  const m = MULE_REAL_LENGTH_M / (p.noseF - p.tailF);
  const [fE, gE, hE] = MULE_EYE;
  const X = (g) => (g - gE) * m, Y = (f) => (f - fE) * m, Z = (h) => (h - hE) * m;
  const toS = (f, gh) => [X(gh[0]), Y(f), Z(gh[1])];
  const WALL = 0.06 / m;
  const zF = -1.15;                                             // the cockpit floor, a person below the eye
  const room = buildRoom({ Hl, m, X, Y, Z, toS, WALL, zF, p });

  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const f of room.faces) for (const q of f.p) {
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]);
    y1 = Math.max(y1, q[1]); z0 = Math.min(z0, q[2]); z1 = Math.max(z1, q[2]);
  }
  const xCentre = X(0), halfW = Math.max(xCentre - x0, x1 - xCentre) + 1e-6;
  // The crew-door window, off the exterior: the bay 0.48–0.62 and the k0/k5 band (h 0 → vertex 1).
  const r55 = Hl.ring(0.55);
  const winY = [Y(0.48) + 0.02, Y(0.62) - 0.02], winZ = [Z(r55[0][1]), Z(r55[1][1])];

  // THE GLASS: one pane per exterior glass facet, on the facet itself, 3 mm in from the skin. Drawn
  // by the renderer as film, never part of shellFaces, so every sight line stays an open hole.
  const glass = room.holes.map((h) => {
    const q = h.outer;
    let n = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])));
    if (dot(n, h.centre) > 0) n = mul(n, -1);            // toward the inside
    return q.map((v) => add(v, mul(n, 0.003)));
  });

  const P = {
    label: 'Twin Otter flight deck',
    glass,
    xCentre, halfW,
    floor: z0 - 1e-6, roof: z1 + 1e-6, front: y1 + 1e-6, back: y0 - 1e-6,
    winY, winZ,
    // ── measured off the hull ──
    headerZ: Z(Hl.ring(p.glaze.wsF)[3][1]) - 0.06,
    // ── a person, in metres ──
    dashY: 0.66, dashZ: -0.13, pillarW: 0.05, centrePost: 0.025,
    seatZ: -0.76, seatHalf: 0.24, seatY: [-0.40, 0.08], backZ: 0.14, seats: 2,
    fit: 'mule', craft: 'mule', normalLit: true,
    // Panel floods under the glareshield lip and one over the quadrant's levers.
    // After dark the floods are bright enough to read the panel by (the Drake's 2.2 is the bar).
    floodGain: 1.8, glare: 0.5,
    floods: [{ p: [0.0, 0.60, -0.30], r: 0.42 }, { p: [xCentre, 0.60, -0.30], r: 0.40 },
      { p: [2 * xCentre, 0.60, -0.30], r: 0.42 }, { p: [xCentre, 0.48, -0.44], r: 0.30 }],
    room: muleShell,
    mule: { m, X, Y, Z, toS, Hl, zF, WALL, eye: MULE_EYE, faces: room.faces, glassHoles: room.holes, statics: null },
    hotspots(live) { return muleHotspots(this, live); },
  };
  if (row === FW_ROWS.prop) PROFILE = P;
  return P;
}

// ── THE ROOM ─────────────────────────────────────────────────────────────────
// Built once: the lining lofted on the exterior's stations, the glass as holes with a reveal out to
// the skin, the frame posts, the floor, the bulkhead and the cabin behind it.
function buildRoom({ Hl, m, X, Y, Z, toS, WALL, zF, p }) {
  const faces = [], holes = [];
  const put = (pp, n, tone, k, rgb, emis) => faces.push({ p: pp, n, tone, k, rgb, emis: emis || 0 });
  const GZ = Hl.GZ, NS = Hl.sides;
  // Stations: the exterior's own through the cockpit, plus the bulkhead and a slice of cabin aft.
  const F_BACK = 0.12, F_BULK = 0.30, F_FRONT = 0.84;
  const ST = [...new Set([F_BACK, 0.24, F_BULK, ...Hl.stations.filter((f) => f > F_BULK && f <= F_FRONT)])].sort((a, b) => a - b);
  const outer = new Map(), inner = new Map();
  for (const f of ST) { const R = Hl.ring(f); outer.set(f, R); inner.set(f, insetRing(R, WALL)); }
  const O = (f, k) => toS(f, outer.get(f)[((k % NS) + NS) % NS]);
  const I = (f, k) => toS(f, inner.get(f)[((k % NS) + NS) % NS]);
  const above = (poly) => clipHalf(poly, (q) => q[2] - zF);
  const centreOf = (f) => toS(f, [0, Hl.czAt(f)]);
  const glz = (fa, fb, k) => fa >= F_BULK - 1e-9 && Hl.glazed((fa + fb) / 2, ((k % NS) + NS) % NS);
  const wsBay = (fb) => fb >= GZ.wsF - 1e-6;
  const posts = [], postKeys = new Set();

  for (let i = 0; i < ST.length - 1; i++) {
    const fa = ST[i], fb = ST[i + 1], c = centreOf((fa + fb) / 2);
    for (let k = 0; k < NS; k++) {
      if (glz(fa, fb, k)) {
        // ── A PANE: a hole, a reveal out to the skin on every edge that meets solid ──
        const oc = mul(add(add(O(fa, k), O(fa, k + 1)), add(O(fb, k), O(fb, k + 1))), 0.25);
        holes.push({ f: [fa, fb], k, outer: [O(fa, k), O(fa, k + 1), O(fb, k + 1), O(fb, k)], centre: oc });
        const edges = [
          [[fa, k], [fa, k + 1], glz(ST[i - 1] ?? -9, fa, k), fa < GZ.wsF && glz(ST[i - 1] ?? -9, fa, k)],
          [[fb, k], [fb, k + 1], ST[i + 2] != null && glz(fb, ST[i + 2], k), fb < GZ.wsF && ST[i + 2] != null && glz(fb, ST[i + 2], k)],
          [[fa, k], [fb, k], glz(fa, fb, k - 1), wsBay(fb) && [1, 3, 5].includes(((k % NS) + NS) % NS)],
          [[fa, k + 1], [fb, k + 1], glz(fa, fb, k + 1), wsBay(fb) && [1, 3, 5].includes((k + 1) % NS)],
        ];
        for (const [[f0, k0], [f1, k1], nbGlass, post] of edges) {
          const i0 = I(f0, k0), i1 = I(f1, k1), o0 = O(f0, k0), o1 = O(f1, k1);
          if (!nbGlass) {
            const mid = mul(add(i0, i1), 0.5);
            let rn = norm(cross(sub(i1, i0), sub(o0, i0)));
            if (dot(rn, sub(oc, mid)) < 0) rn = mul(rn, -1);
            put([i0, i1, o1, o0], rn, 'pil', 0.15, T.frame);
            continue;
          }
          // Between two panes: a frame post, once, at mid-thickness of the skin.
          const key = [f0, ((k0 % NS) + NS) % NS, f1, ((k1 % NS) + NS) % NS].join(':');
          if (post && !postKeys.has(key)) { postKeys.add(key); posts.push([mul(add(i0, o0), 0.5), mul(add(i1, o1), 0.5)]); }
        }
        continue;
      }
      // ── A PANEL OF LINING ──
      const q = [I(fa, k), I(fa, k + 1), I(fb, k + 1), I(fb, k)];
      let n = norm(cross(sub(q[1], q[0]), sub(q[3], q[0])));
      const qc = mul(add(add(q[0], q[1]), add(q[2], q[3])), 0.25);
      if (dot(n, sub(c, qc)) < 0) n = mul(n, -1);
      const poly = above(q);
      if (poly.length < 3) continue;
      // The nose ahead of the windscreen is painted anti-glare black, seen over the glareshield.
      const nose = fa >= 0.70 - 1e-9;
      const low = (k >= 6 && k <= 11);
      const kk = ((k % NS) + NS) % NS, stripe = kk === 3 || kk === 2;
      put(poly, n, 'pil', nose ? 0.1 : (low ? -0.12 : 0.05), nose ? (stripe ? T.nose : T.noseTop) : (low ? ((i + k) & 1 ? T.lining : T.liningDk) : T.headliner));
    }
  }
  // The posts, turned into faces by the kit.
  const K = makeKit((fs, tone, k, fwd, rgb, emis) => { for (const f of fs) faces.push({ p: f.p, n: f.n, tone, k, rgb, emis: emis || 0 }); }, false);
  for (const [a, b] of posts) K.rod(a, b, 0.024, 'pil', 0.2, T.frame, 0, 6);

  // ── RIBS: the fuselage frames, exposed aft of the cockpit, over the lining ──
  const ribAt = (f) => {
    const R = insetRing(outer.get(f) || Hl.ring(f), WALL + 0.02 / m);
    for (let k = 0; k < NS; k++) {
      const a = toS(f, R[k]), b = toS(f, R[(k + 1) % NS]);
      if (a[2] < zF + 0.02 && b[2] < zF + 0.02) continue;
      const seg = clipHalf([a, b, b], (q) => q[2] - (zF + 0.02));
      if (seg.length >= 2) K.rod(seg[0], seg[1], 0.022, 'pil', 0.05, T.rib, 0, 4, false);
    }
  };
  ribAt(0.24);

  // ── THE FLOOR: ribbed rubber over plate, run under the walls ──
  const floorX = (f) => {
    const R = insetRing(outer.get(f), WALL), h = zF / m + MULE_EYE[2];
    const xs = [];
    for (let k = 0; k < NS; k++) {
      const a = R[k], b = R[(k + 1) % NS];
      if ((a[1] - h) * (b[1] - h) <= 0 && a[1] !== b[1]) xs.push(a[0] + (b[0] - a[0]) * (h - a[1]) / (b[1] - a[1]));
    }
    if (xs.length < 2) return null;
    return [X(Math.min(...xs)), X(Math.max(...xs))];
  };
  for (let i = 0; i < ST.length - 1; i++) {
    const fa = ST[i], fb = ST[i + 1], A = floorX(fa), B = floorX(fb);
    if (!A && !B) continue;
    const xc = X(0), a = A || [xc, xc], b = B || [xc, xc];
    put([[a[0], Y(fa), zF], [a[1], Y(fa), zF], [b[1], Y(fb), zF], [b[0], Y(fb), zF]], [0, 0, 1], 'floor', -0.2, T.floor);
  }
  // The rubber mats in the two footwells, ribbed across.
  for (const cx of [0, 2 * X(0)]) {
    for (let r = 0; r < 9; r++) {
      const y = 0.12 + r * 0.10;
      K.box(cx - 0.24, y, zF, cx + 0.24, y + 0.06, zF + 0.012, 'floor', -0.1, T.mat);
    }
  }

  // ── THE BULKHEAD at the cockpit's back, with the opening into the cabin cut in it ──
  const capAt = (f) => above(inner.get(f).map((gh) => toS(f, gh)));
  const xc = X(0), dx0 = xc - 0.32, dx1 = xc + 0.32, dTop = 0.18, yb = Y(F_BULK);
  const cap = capAt(F_BULK);
  const piece = (poly, rgb, k) => { if (poly.length >= 3) put(poly, [0, 1, 0], 'post', k, rgb); };
  piece(clipHalf(cap, (q) => dx0 - q[0]), T.bulk, -0.1);
  piece(clipHalf(cap, (q) => q[0] - dx1), T.bulk, -0.1);
  piece(clipHalf(clipHalf(clipHalf(cap, (q) => q[0] - dx0), (q) => dx1 - q[0]), (q) => q[2] - dTop), T.bulk, -0.1);
  // The door frame, as solids, so the opening has depth.
  K.box(dx0 - 0.03, yb - 0.02, zF, dx0, yb + 0.04, dTop, 'post', 0.1, T.frame);
  K.box(dx1, yb - 0.02, zF, dx1 + 0.03, yb + 0.04, dTop, 'post', 0.1, T.frame);
  K.box(dx0 - 0.03, yb - 0.02, dTop - 0.03, dx1 + 0.03, yb + 0.04, dTop, 'post', 0.1, T.frame);
  // The cargo net across it, olive webbing on a grid, hooked at the corners.
  const ny = yb + 0.05;
  for (let i = 0; i <= 6; i++) { const x = lerp(dx0 + 0.02, dx1 - 0.02, i / 6); K.rod([x, ny, zF + 0.03], [x, ny, dTop - 0.04], 0.007, 'post', 0.05, T.webbing, 0, 4); }
  for (let j = 0; j <= 7; j++) { const z = lerp(zF + 0.05, dTop - 0.05, j / 7); K.rod([dx0 + 0.02, ny, z], [dx1 - 0.02, ny, z], 0.007, 'post', 0.05, T.webbing, 0, 4); }
  // The cabin's far end, dim.
  const back = capAt(F_BACK);
  if (back.length >= 3) put(back, [0, 1, 0], 'post', -0.4, T.dark);
  // The front: the nose's inside end, under the glareshield.
  const front = capAt(F_FRONT);
  if (front.length >= 3) put(front, [0, -1, 0], 'post', -0.3, T.nose);

  // ── THE CABIN: freight strapped to the floor aft of the net ──
  const yc0 = Y(F_BACK) + 0.15;
  const crate = (x0c, y0c, w, d, h, rgb) => {
    K.box(x0c, y0c, zF, x0c + w, y0c + d, zF + h, 'post', -0.05, rgb);
    K.box(x0c - 0.005, y0c + d * 0.3, zF, x0c + w + 0.005, y0c + d * 0.3 + 0.05, zF + h + 0.005, 'post', 0.1, T.strap);
  };
  crate(xc - 0.75, yc0, 0.55, 0.55, 0.60, T.cargo);
  crate(xc - 0.70, yc0 + 0.60, 0.45, 0.40, 0.42, T.cargoDk);
  crate(xc + 0.05, yc0 + 0.05, 0.60, 0.70, 0.75, T.cargoDk);
  crate(xc + 0.10, yc0 + 0.05, 0.40, 0.40, 1.05, T.cargo);
  // The seat tracks down the cabin floor, and tie-down rings along them.
  for (const dx of [-0.55, 0.55]) {
    K.box(xc + dx - 0.02, Y(F_BACK) + 0.05, zF, xc + dx + 0.02, Y(F_BULK) - 0.02, zF + 0.015, 'floor', 0.2, C.steel);
    for (let j = 0; j < 4; j++) {
      const y = lerp(Y(F_BACK) + 0.2, Y(F_BULK) - 0.2, j / 3);
      K.torus([xc + dx, y, zF + 0.04], [0, 1, 0], [0, 0, 1], 0.03, 0.005, 12, 'floor', 0.3, C.chrome, 0.05, Math.PI * 0.05, Math.PI * 0.95);
    }
  }
  // The load straps over the crates, ratchet to ring.
  K.rod([xc - 0.78, yc0 + 0.35, zF + 0.04], [xc - 0.75, yc0 + 0.35, zF + 0.60], 0.012, 'post', 0.1, T.strap, 0, 4);
  K.rod([xc - 0.75, yc0 + 0.35, zF + 0.60], [xc - 0.20, yc0 + 0.35, zF + 0.60], 0.012, 'post', 0.1, T.strap, 0, 4);
  K.rod([xc + 0.68, yc0 + 0.45, zF + 0.04], [xc + 0.65, yc0 + 0.45, zF + 0.75], 0.012, 'post', 0.1, T.strap, 0, 4);

  // ── THE STRINGERS down the cabin walls, over the lining ──
  const wallAt = (f, kf, inward) => {
    const R = insetRing(Hl.ring(f), WALL + inward / m), k0 = Math.floor(kf), t = kf - k0;
    const a = R[((k0 % NS) + NS) % NS], b = R[((k0 + 1) % NS + NS) % NS];
    return toS(f, [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  };
  for (const kf of [0.5, 1.5, 2.5, 3.5, 4.5, 5.5, 6.5, 10.5, 11.5]) {
    const a = wallAt(F_BACK + 0.005, kf, 0.018), b = wallAt(F_BULK - 0.005, kf, 0.018);
    if (a[2] > zF + 0.03) K.rod(a, b, 0.014, 'pil', 0.05, T.rib, 0, 4, false);
  }
  // ── THE COCKPIT SIDEWALL PADS, below each door window: quilted vinyl in rolls ──
  for (const side of [6.3, 12 - 0.3 - 2.4]) for (let r = 0; r < 5; r++) {
    const kf = side + r * 0.48;
    for (let s = 0; s < 4; s++) {
      const f0 = lerp(0.35, 0.47, s / 4), f1 = lerp(0.35, 0.47, (s + 1) / 4) - 0.004;
      const pts = [wallAt(f0, kf, 0.012), wallAt(f1, kf, 0.012), wallAt(f1, kf + 0.44, 0.012), wallAt(f0, kf + 0.44, 0.012)];
      if (pts.some((q) => q[2] < zF + 0.02)) continue;
      let n = norm(cross(sub(pts[1], pts[0]), sub(pts[3], pts[0])));
      const cc = centreOf((f0 + f1) / 2), pc = mul(add(add(pts[0], pts[1]), add(pts[2], pts[3])), 0.25);
      if (dot(n, sub(cc, pc)) < 0) n = mul(n, -1);
      put(pts, n, 'pil', (r + s) & 1 ? 0.02 : -0.08, (r + s) & 1 ? T.liningDk : T.lining);
    }
  }

  // ── THE CREW DOORS: each pilot's door is the bay the door window is in ──
  const wallPt = (f, kf, inward = 0.012) => {
    const R = insetRing(Hl.ring(f), WALL + inward / m), k0 = Math.floor(kf), t = kf - k0;
    const a = R[((k0 % NS) + NS) % NS], b = R[((k0 + 1) % NS + NS) % NS];
    return toS(f, [lerp(a[0], b[0], t), lerp(a[1], b[1], t)]);
  };
  for (const [kTop, kBot, sgn] of [[6, 8.6, -1], [0, -2.6, 1]]) {
    // The seal round the door below the window: the two edges and the bottom.
    const ks = [], NK = 5;
    for (let j = 0; j <= NK; j++) ks.push(lerp(kTop, kBot, j / NK));
    const kk = (x) => (sgn < 0 ? x : x + NS);
    for (const f of [0.483, 0.617]) for (let j = 0; j < NK; j++) {
      const a = wallPt(f, kk(ks[j])), b = wallPt(f, kk(ks[j + 1]));
      if (a[2] > zF + 0.02 && b[2] > zF + 0.02) K.rod(a, b, 0.010, 'pil', 0.0, T.seal, 0, 4, false);
    }
    const bot = [wallPt(0.483, kk(kBot)), wallPt(0.617, kk(kBot))];
    if (bot[0][2] > zF + 0.02) K.rod(bot[0], bot[1], 0.010, 'pil', 0.0, T.seal, 0, 4, false);
    // The handle: a lever on a boss, forward on the door card, and an arm-rest pad.
    const hb = wallPt(0.60, kk(kTop + (kBot - kTop) * 0.22), 0.02), ht = add(hb, [0, -0.13, 0.01]);
    K.rod(hb, add(hb, [-sgn * 0.02, 0, 0]), 0.018, 'pil', 0.2, C.chrome, 0.05, 8);
    K.rod(add(hb, [-sgn * 0.03, 0, 0]), add(ht, [-sgn * 0.03, 0, 0]), 0.009, 'pil', 0.3, C.chrome, 0.05, 6);
    const ar = wallPt(0.53, kk(kTop + (kBot - kTop) * 0.3), 0.03);
    K.box(ar[0] - 0.03, ar[1] - 0.18, ar[2] - 0.03, ar[0] + 0.03, ar[1] + 0.12, ar[2], 'pil', 0.1, T.seatDk);
  }
  return { faces, holes };
}

// ── THE SHELL, AS interior-shell.js CALLS IT ─────────────────────────────────
// ⚠ THE HULL AND THE STATICS GO OUT AS ONE RUN AFTER THE FIRST FRAME. Every face in them is pushed
// with the same arguments every frame, so the collector hands back the same wrapper for each (the
// `stable` cache in shellFaces) and the run is the same objects in the same order, always. So the
// wrappers are kept as an array and pushed in one pass, and the output says where the run sits
// (`staticRun`, `staticAt`), which lets pushInteriorShell replay its records without a per-face test.
// About 5,900 of a cockpit's 6,000 faces. A push without `out` (any other collector) takes the old path.
function muleShell(P, live, push, rich) {
  const D = P.mule, out = push.out;
  if (out && D.run) {
    const at = out.length, R = D.run;
    for (let i = 0; i < R.length; i++) out.push(R[i]);
    out.staticRun = R; out.staticAt = at;
  } else {
    const at = out ? out.length : 0;
    for (const f of D.faces) push(f.one || (f.one = Object.assign([{ p: f.p, n: f.n }], { stable: true })), f.tone, f.k, false, f.rgb, f.emis || 0);
    if (!D.statics) {
      const S = [];
      muleStatic(P, (fs, tone, k, fwd, rgb, emis) => { for (const f of fs) S.push({ p: f.p, n: f.n, tone, k, fwd, rgb, emis }); });
      D.statics = S;
    }
    for (const f of D.statics) push(f.one || (f.one = Object.assign([{ p: f.p, n: f.n }], { stable: true })), f.tone, f.k, f.fwd, f.rgb, f.emis || 0);
    if (out) D.run = out.slice(at);
  }
  if (rich) muleFit(P, live, push);
}

// ── WHERE THINGS ARE ─────────────────────────────────────────────────────────
// One table, read by the geometry and the hotspots, so a click lands on the thing it names.
function layout(P) {
  const xC = P.xCentre, y = P.dashY, top = P.dashZ - 0.02;
  const roofIn = P.mule.Z(P.mule.Hl.ring(0.55)[3][1] - P.mule.WALL);
  return {
    xC, y, top, roofIn,
    six: { z: [top - 0.075, top - 0.175], dx: 0.098, R: 0.037 },
    ann: { x: xC, z: top - 0.025 },
    eng: { x: [xC - 0.040, xC + 0.040], z: [0, 1, 2, 3, 4].map((i) => top - 0.072 - i * 0.061), R: 0.026 },
    // The left column, between the wheel's right horn and the engine pairs, top to bottom: the tanks,
    // the load meter and suction, the two engines' oil, then where the trim and the flaps stand.
    side: { x: [xC - 0.21, xC - 0.14], fuel: top - 0.075, load: top - 0.175, oil: top - 0.270, trim: top - 0.3135, flap: top - 0.3505, R: 0.027 },
    // The start panel, left of the clock: the ignition key, its two lamps under it, and the two
    // light switches under those. Above the wheel's left horn from the seat; the gate casts to it.
    start: { x0: -0.425, x1: -0.245, z0: top - 0.258, z1: top - 0.035,
      key: [-0.335, top - 0.108], keyR: 0.021,
      lamp: { z: top - 0.168, x: [-0.375, -0.295] },
      sw: { z: top - 0.210, x: [-0.388, -0.335, -0.282] } },
    // The GPS and the radios under it, between the engine column and the co-pilot's six-pack.
    gps: { x: xC + 0.18, z: top - 0.10, hw: 0.07, hh: 0.055 },
    radio: { x: xC + 0.19, w: 0.10, z0: top - 0.325, z1: top - 0.185 },
    col: (x) => ({ pivot: [x, 0.64, P.mule.zF + 0.05] }),
    con: { x0: xC - 0.13, x1: xC + 0.13, y0: -0.36, y1: 0.10, zb: roofIn - 0.12, zt: roofIn - 0.012 },
    // The quadrant: a drum on a pedestal under the engine column, the levers swinging fore and aft
    // about its axle. `back` is idle, toward you, and `fore` is all of it.
    quad: { x0: xC - 0.162, x1: xC + 0.176, y: 0.60, z: -0.64, r: 0.05, len: 0.13, back: -0.70, fore: 0.25,
      xs: [-0.126, -0.090, -0.032, -0.002, 0.056, 0.086], flap: 0.142 },
    trim: { c: [xC - 0.180, 0.56, -0.555], r: 0.062 },
    dome: [xC, -0.46, roofIn - 0.01],
  };
}
// The three light circuits the sim has, as cockpit.js names them. ⚠ ONLY THESE: the row this replaced
// was BAT, GEN L, GEN R, BCN, LAND, TAXI and NAV, and five of the seven did nothing when clicked.
const SW = [['panel', 'PANEL'], ['land', 'LAND'], ['dome', 'DOME']];
// The key's three detents, as angles on the panel (0 is to the right, anticlockwise is up).
const KEY_AT = { off: Math.PI * 5 / 6, on: Math.PI / 2, start: Math.PI / 6 };

export function muleHotspots(P, live) {
  const Y = layout(P), L = live || {}, Kd = makeKit(() => {});
  const Pn = Kd.panel([0, Y.y, 0], [1, 0, 0], [0, 0, 1]);
  const at = (x, z) => Pn.pt(x, z, 0.01);
  const S = Y.start;
  // The ignition is 'ck:master', the id every kit cockpit's engine master uses (cockpit.js DK_ACT).
  const out = [{ id: 'ck:master', p: at(...S.key), r: 0.026, kind: 'click' }];
  SW.forEach(([id], i) => out.push({ id: 'ck:' + id, p: at(S.sw.x[i], S.sw.z), r: 0.019, kind: 'click' }));
  // Each power lever moves its own engine; a hand between the two paddles moves the pair.
  const thrs = muleLevers(L), k0 = leverKnob(Y, Y.quad.xs[0], thrs[0]), k1 = leverKnob(Y, Y.quad.xs[1], thrs[1]);
  // It's taken at the barrels' near side, where the hand lands, not on the line through their middles.
  const mid = k0.map((v, i) => (v + k1[i]) / 2);
  out.push({ id: 'throttle', p: add(mid, mul(norm(mid), -0.012)), r: 0.016, kind: 'throttle' });
  out.push({ id: 'thr0', p: k0, r: 0.03, kind: 'throttle', engine: 0 }, { id: 'thr1', p: k1, r: 0.03, kind: 'throttle', engine: 1 });
  out.push({ id: 'ck:flaps', p: leverKnob(Y, Y.quad.flap, flapAt(L)), r: 0.025, kind: 'click' });
  out.push({ id: 'trim', p: Y.trim.c, r: 0.062, kind: 'trim' });
  out.push(gpsHotspot(Pn, Y.gps.x, Y.gps.z, 0.06));
  const yk = yokeFrame(Y, 0, clamp(num(L.stickY), -1, 1));
  out.push({ id: 'yoke', p: yk.hub, r: 0.12, kind: 'yoke' });
  return out;
}

// The two power levers, left then right: cockpit.js's split, or the ganged lever twice.
const muleLevers = (L) => [0, 1].map((e) => clamp(num(L.throttles?.[e], num(L.throttle)), 0, 1));

// The flap lever stands forward with the flaps up and comes back a notch at a time.
const flapAt = (L) => 1 - clamp(num(L.flapNotch), 0, 3) / 3;
// How far a lever leans, off straight up (forward is +), and where its knob is: read by the drawing and
// the hotspots both.
const leverAng = (Y, v) => lerp(Y.quad.back, Y.quad.fore, clamp(v, 0, 1));
function leverKnob(Y, x, v) {
  const q = Y.quad, th = leverAng(Y, v);
  return [Y.xC + x, q.y + Math.sin(th) * q.len, q.z + Math.cos(th) * q.len];
}
// The control column: pivoted at the floor ahead of the seat, leaning back to the wheel. Pulling
// (stickY +) brings the wheel toward you.
const COL = { lean: 0.187, swing: 0.14, len: 0.753 };
function yokeFrame(Y, x, elev) {
  const piv = Y.col(x).pivot, th = COL.lean + clamp(elev, -1, 1) * COL.swing, len = COL.len;
  const hub = add(piv, [0, -Math.sin(th) * len, Math.cos(th) * len]);
  return { piv, hub, axis: norm(sub(hub, piv)) };
}

// ── WHAT DOES NOT MOVE ───────────────────────────────────────────────────────
// Built once and kept: the panel slab and glareshield, the console, the stack bezels, the seats.
function muleStatic(P, push) {
  const K = makeKit(push), Y = layout(P), D = P.mule, xC = Y.xC;
  const Hl = D.Hl;
  // The inner ring at a station, in shell metres.
  const secAt = (f) => insetRing(Hl.ring(f), D.WALL + 0.004 / D.m).map((gh) => D.toS(f, gh));
  const fPanel = MULE_EYE[0] + P.dashY / D.m;
  // ── THE PANEL: the fuselage section at the panel station, from the knee to the glareshield ──
  const sec = secAt(fPanel).map((q) => [q[0], P.dashY, q[2]]);
  const slab = clipHalf(clipHalf(sec, (q) => P.dashZ - q[2]), (q) => q[2] - (P.dashZ - 0.56));
  if (slab.length >= 3) push([{ p: slab, n: [0, -1, 0] }], 'dash', 0.1, true, T.panel, 0);
  // Its lower edge, a rolled lip.
  const xs = slab.map((q) => q[0]), sxL = Math.min(...xs) + 0.02, sxR = Math.max(...xs) - 0.02;
  K.box(sxL, P.dashY - 0.03, P.dashZ - 0.58, sxR, P.dashY, P.dashZ - 0.55, 'dash', -0.1, T.panelDk);
  // ── THE GLARESHIELD: a hood over the panel, forward to the screen, crackle black ──
  // ⚠ SHALLOW, AND THE DECK AHEAD OF IT FALLS AWAY. The first cut ran the hood flat at dash height
  // all the way to the screen, 0.6 m of black that filled the middle of the forward view and hid
  // the panel. Now the hood is a 10 cm lip whose edge is 11° below the eye (atan 0.13/0.66), and
  // ahead of it a painted coaming slopes down to the screen's foot, the way the Otter's does.
  const hoodAt = (f, z = P.dashZ) => {
    const R = secAt(f), pts = [];
    for (let k = 0; k < R.length; k++) {
      const a = R[k], b = R[(k + 1) % R.length];
      if ((a[2] - z) * (b[2] - z) <= 0 && a[2] !== b[2]) pts.push(a[0] + (b[0] - a[0]) * (z - a[2]) / (b[2] - a[2]));
    }
    return pts.length >= 2 ? [Math.min(...pts), Math.max(...pts)] : null;
  };
  const w0 = hoodAt(fPanel);
  const yLip = P.dashY + 0.10, fLip = MULE_EYE[0] + yLip / D.m, wl = hoodAt(fLip);
  push([{ p: [[w0[0] + 0.01, P.dashY, P.dashZ], [w0[1] - 0.01, P.dashY, P.dashZ], [wl[1] - 0.01, yLip, P.dashZ], [wl[0] + 0.01, yLip, P.dashZ]], n: [0, 0, 1] }],
    'dash', 0.3, true, T.shield, 0);
  K.box(w0[0] + 0.02, P.dashY - 0.035, P.dashZ - 0.02, w0[1] - 0.02, P.dashY, P.dashZ, 'dash', 0.2, T.shield);
  // The coaming: from the lip down to the foot of the screen, split in rows so it reads as panels.
  const zFoot = -0.17, fFoot = 0.70, NR = 4;
  for (let i = 0; i < NR; i++) {
    const t0 = i / NR, t1 = (i + 1) / NR;
    const fa = lerp(fLip, fFoot, t0), fb = lerp(fLip, fFoot, t1), za = lerp(P.dashZ, zFoot, t0), zb = lerp(P.dashZ, zFoot, t1);
    const a = hoodAt(fa, za), b = hoodAt(fb, zb);
    if (!a || !b) continue;
    const pa = [[a[0] + 0.01, D.Y(fa), za], [a[1] - 0.01, D.Y(fa), za], [b[1] - 0.01, D.Y(fb), zb], [b[0] + 0.01, D.Y(fb), zb]];
    let n = norm(cross(sub(pa[1], pa[0]), sub(pa[3], pa[0]))); if (n[2] < 0) n = mul(n, -1);
    push([{ p: pa, n }], 'dash', 0.2, true, i & 1 ? T.cowl : T.cowlDk, 0);
  }
  // ── THE RADIO STACK bezel, the breaker panel, the placards ──
  const ink0 = [24, 24, 26];
  const Pn = K.panel([0, P.dashY, 0], [1, 0, 0], [0, 0, 1], 'dash', 0.2);
  const r = Y.radio;
  Pn.rect(r.x - r.w, r.z0, r.x + r.w, r.z1, T.stack, 0, 0.002);
  // ⚠ THE ANNUNCIATOR STRIP LIES ON THE PANEL. It was a box standing 10 cm out of it, and from the
  // seat it covered the top pair of engine dials and both their names.
  Pn.stud(Y.ann.x, Y.ann.z, 0.164, 0.0125, 0.003, T.stack, 0, 0);
  // The flight instruments and the engine's stand on darker plates of their own, let into the grey.
  Pn.stud(0, (Y.six.z[0] + Y.six.z[1]) / 2 - 0.006, 0.142, 0.086, 0.002, T.stack, 0, 0);
  Pn.stud(xC, (Y.eng.z[0] + Y.eng.z[4]) / 2, 0.076, 0.156, 0.002, T.stack, 0, 0);
  // Dzus fasteners round the board, quarter-turn slots and all, so it reads as a panel you can take out.
  for (const x of [-0.45, -0.23, 0.36, 0.545, 0.75]) for (const z of [Y.top - 0.018, Y.top - 0.50]) {
    Pn.disc(x, z, 0.0048, T.bezel, 0.02, 0.002, 8);
    Pn.rect(x - 0.0036, z - 0.0007, x + 0.0036, z + 0.0007, ink0, 0, 0.003);
  }
  for (let row = 0; row < 3; row++) for (let i = 0; i < 12; i++) {
    Pn.disc(1.12 + i * 0.022, Y.top - 0.08 - row * 0.05, 0.006, [24, 24, 26], 0, 0.003, 6);
    Pn.disc(1.12 + i * 0.022, Y.top - 0.08 - row * 0.05, 0.0035, i % 5 === 3 ? T.amber : C.white, 0.05, 0.006, 6);
  }
  // The placards say something. They were blank cream strips, which from the seat read as labels
  // that had worn off. The limit is the flight model's own (flight-model.js mule.vne).
  const ink = [24, 24, 26];
  Pn.rect(1.10, Y.top - 0.24, 1.38, Y.top - 0.215, T.placard, 0.1, 0.002);
  Pn.fitText('CIRCUIT BREAKERS', 1.24, Y.top - 0.2275, 0.26, 0.012, ink, 0, 0.003);
  for (const cx of [0, 2 * xC]) {
    Pn.rect(cx - 0.05, Y.six.z[1] - 0.070, cx + 0.05, Y.six.z[1] - 0.055, T.placard, 0.1, 0.002);
    Pn.fitText('VNE 185 KT', cx, Y.six.z[1] - 0.0625, 0.09, 0.0095, ink, 0, 0.003);
  }
  // A whiskey compass on the centre post, where the Otter's is.
  const wc = [xC, P.dashY + 0.28, P.headerZ - 0.02];
  K.box(wc[0] - 0.035, wc[1] - 0.03, wc[2] - 0.035, wc[0] + 0.035, wc[1] + 0.03, wc[2] + 0.02, 'dash', 0.1, [30, 30, 34]);
  K.rod([wc[0], wc[1] + 0.03, wc[2]], [wc[0], wc[1] + 0.12, wc[2] + 0.06], 0.008, 'dash', 0.1, [30, 30, 34], 0, 5);

  // ── THE OVERHEAD CONSOLE ─────────────────────────────────────────────────
  const c = Y.con;
  K.box(c.x0, c.y0, c.zb, c.x1, c.y1, c.zt, 'hdr', -0.15, T.quad);
  // ── THE QUADRANT: a painted pedestal up from the floor, with the levers' drum along its top ──
  const q = Y.quad, dir = (t) => [0, Math.sin(t), Math.cos(t)], NQ = 12;
  K.box(q.x0, q.y - q.r, D.zF, q.x1, P.dashY, q.z, 'dash', 0.0, T.quad);
  const rim = [];
  for (let i = 0; i <= NQ; i++) rim.push(lerp(-Math.PI / 2, Math.PI / 2, i / NQ));
  const onDrum = (x, t, rad = q.r) => add([x, q.y, q.z], mul(dir(t), rad));
  for (let i = 0; i < NQ; i++) {
    K.face([onDrum(q.x0, rim[i]), onDrum(q.x1, rim[i]), onDrum(q.x1, rim[i + 1]), onDrum(q.x0, rim[i + 1])], dir((rim[i] + rim[i + 1]) / 2), 'dash', 0.1, T.quad, 0);
  }
  for (const [x, s] of [[q.x0, -1], [q.x1, 1]]) {
    K.face(rim.map((t) => onDrum(x, t)), [s, 0, 0], 'dash', 0, T.quad, 0);
    // A turned rim at each end of the drum.
    K.tube(rim.map((t) => onDrum(x, t)), 0.004, 'dash', 0.2, T.bezel, 0, { sides: 6, up: [1, 0, 0] });
  }
  // The slots the levers come up through, each cut round the drum, with a brushed plate either side of it.
  const strip = (x, hw, t0, t1, lift, rgb) => {
    for (let i = 0; i < 8; i++) {
      const a = lerp(t0, t1, i / 8), b = lerp(t0, t1, (i + 1) / 8), R0 = q.r + lift;
      K.face([onDrum(x - hw, a, R0), onDrum(x + hw, a, R0), onDrum(x + hw, b, R0), onDrum(x - hw, b, R0)], dir((a + b) / 2), 'dash', 0.1, rgb, 0);
    }
  };
  for (const x of [...q.xs, q.flap]) strip(xC + x, 0.0085, q.back - 0.10, q.fore + 0.10, 0.0008, T.quadDk);
  for (const x of [...q.xs, q.flap]) strip(xC + x, 0.0040, q.back - 0.06, q.fore + 0.06, 0.0016, [8, 8, 9]);
  // The flaps' four stops, cut beside their slot.
  for (let i = 0; i <= 3; i++) { const t = leverAng(Y, i / 3); strip(xC + q.flap + 0.0155, 0.005, t - 0.02, t + 0.02, 0.0012, T.placard); }
  // POWER, PROP, FUEL and FLAPS on the drum's near face, a plate to each, in the levers' own colours.
  const tL = -1.16, Ql = K.panel(add([xC, q.y, q.z], mul(dir(tL), q.r + 0.0015)), [1, 0, 0], [0, Math.cos(tL), -Math.sin(tL)], 'dash', 0.1);
  for (const [x, hw, rgb, nm, fg] of [[-0.108, 0.037, T.placard, 'POWER', ink0], [-0.017, 0.032, T.knobProp, 'PROP', C.white], [0.071, 0.032, T.knobFuel, 'FUEL', C.white], [q.flap, 0.030, T.placard, 'FLAPS', ink0]]) {
    Ql.rect(x - hw, -0.0095, x + hw, 0.0095, rgb, 0.05, 0.001);
    Ql.fitText(nm, x, 0, hw * 2 - 0.008, 0.012, fg, 0.1, 0.002);
  }
  // The trim wheel's axle and its bracket, off the pedestal's left cheek.
  const tc = Y.trim.c;
  K.rod([tc[0] - 0.012, tc[1], tc[2]], [q.x0 + 0.004, tc[1], tc[2]], 0.010, 'dash', 0.1, T.lever, 0, 10);
  K.obox([q.x0 + 0.006, tc[1] + 0.015, (tc[2] + q.z) / 2], [1, 0, 0], [0, 0, 1], [0, 1, 0], 0.006, (tc[2] - q.z) / 2 + 0.02, 0.026, 'dash', 0, T.quad);
  // The dome lamp housing aft of the console.
  K.box(Y.dome[0] - 0.06, Y.dome[1] - 0.06, Y.dome[2] - 0.02, Y.dome[0] + 0.06, Y.dome[1] + 0.06, Y.dome[2], 'hdr', 0.1, [182, 178, 168]);

  // ── THE SUN VISORS, folded up under the header, one each side of the centre post ──
  // ⚠ LAID ALONG THE ROOF'S OWN SLOPE, up to the middle: level, half of each went up through the lining
  // and the rest showed as a brown triangle over your head.
  for (const s of [-1, 1]) {
    const cx = xC + s * xC, vy = 0.530, R = norm([1, 0, -s * 0.108]), c = [cx, vy, Y.con.zt - 0.052];
    K.rod(add(c, mul(R, -0.15)), add(c, mul(R, 0.15)), 0.006, 'hdr', 0.2, T.lever, 0.05, 8);
    K.obox(add(c, [0, -0.068, 0]), R, [0, 1, 0], cross([0, 1, 0], R), 0.145, 0.060, 0.006, 'hdr', 0, T.visor, 0);
    for (const e of [-0.13, 0.13]) K.obox(add(add(c, mul(R, e)), [0, 0, 0.010]), R, [0, 1, 0], cross([0, 1, 0], R), 0.010, 0.012, 0.010, 'hdr', 0, T.panelDk, 0);
  }
  // ── THE HEADSETS, hung on hooks on the bulkhead either side of the opening ──
  const yb = D.Y(0.30) + 0.02;
  for (const hx of [xC - 0.55, xC + 0.55]) {
    const hc = [hx, yb + 0.06, 0.02];
    K.rod([hx, yb, 0.12], [hx, yb + 0.05, 0.12], 0.006, 'post', 0.3, C.chrome, 0.05, 5);
    K.torus(hc, [1, 0, 0], [0, 0, 1], 0.085, 0.009, 14, 'post', 0.1, [30, 30, 32], 0, 0.1, Math.PI - 0.1);
    for (const s of [-1, 1]) {
      const cup = add(hc, [s * 0.085, 0, -0.02]);
      K.rod(add(cup, [-s * 0.01, 0, 0]), add(cup, [s * 0.03, 0, 0]), 0.045, 'post', 0.1, [34, 34, 36], 0, 12);
      K.rod(add(cup, [-s * 0.015, 0, 0]), add(cup, [-s * 0.01, 0, 0]), 0.038, 'post', 0.1, [16, 16, 18], 0, 12, false);
    }
    K.rod(add(hc, [-0.085, 0, -0.02]), [hx - 0.13, yb + 0.07, -0.08], 0.008, 'post', 0.2, [20, 20, 22], 0, 4);   // the boom mic
    K.rod([hx - 0.05, yb + 0.05, -0.06], [hx - 0.04, yb + 0.05, -0.55], 0.004, 'post', 0.1, [20, 20, 22], 0, 4);   // the cord
  }
  // ── THE FIRE EXTINGUISHER, strapped to the bulkhead low on the left ──
  const ex = [xC - 0.72, yb + 0.07, D.zF + 0.12];
  K.rod(ex, add(ex, [0, 0, 0.36]), 0.055, 'post', 0.35, [196, 34, 30], 0, 12);
  K.rod(add(ex, [0, 0, 0.36]), add(ex, [0, 0, 0.42]), 0.02, 'post', 0.3, C.chrome, 0.05, 8);
  K.rod(add(ex, [0, 0, 0.42]), add(ex, [0, 0.09, 0.40]), 0.008, 'post', 0.3, [20, 20, 22], 0, 5);
  for (const dz of [0.08, 0.28]) K.torus(add(ex, [0, 0, dz]), [1, 0, 0], [0, 1, 0], 0.058, 0.006, 12, 'post', 0.2, T.strap, 0);
  // ── A CHECKLIST on a clip, tucked in the left map pocket, and the pocket ──
  const mp = [-0.53, -0.05, -0.62];
  K.box(mp[0], mp[1] - 0.14, mp[2] - 0.12, mp[0] + 0.03, mp[1] + 0.14, mp[2] + 0.02, 'pil', 0.0, [36, 38, 36]);
  const Cl = K.panel([mp[0] + 0.045, mp[1], mp[2] + 0.02], [0, 1, 0], norm([0.2, 0, 1]), 'pil', 0.1);
  Cl.rect(-0.08, -0.11, 0.08, 0.11, C.wood, 0.02, 0.001);
  Cl.rect(-0.07, -0.10, 0.07, 0.08, C.paper, 0.08, 0.002);
  for (let i = 0; i < 8; i++) Cl.rect(-0.06, 0.06 - i * 0.019, 0.05 - (i % 3) * 0.02, 0.064 - i * 0.019, [70, 72, 80], 0, 0.003);
  Cl.rect(-0.02, 0.085, 0.02, 0.105, C.chrome, 0.1, 0.004);

  // ── THE SEATS: tan cloth on a frame, on rails, with a five-point harness ──
  for (const [cx, seed] of [[0, 0], [2 * xC, 1]]) muleSeat(K, cx, P, seed);
  // The seats' and the pedestal's shadows on the floor.
  contactShadow(K, [0, (P.seatY[0] + P.seatY[1]) / 2 - 0.05, D.zF], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.30, 0.34);
  contactShadow(K, [2 * xC, (P.seatY[0] + P.seatY[1]) / 2 - 0.05, D.zF], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.30, 0.34);
  contactShadow(K, [xC, q.y, D.zF], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.24, 0.12);
}

function muleSeat(K, cx, P, seed) {
  const x0 = cx - P.seatHalf, x1 = cx + P.seatHalf, y0 = P.seatY[0], y1 = P.seatY[1], sz = P.seatZ, fl = P.mule.zF;
  const tone = seed ? T.seatDk : T.seat;
  // The rails and the pedestal.
  for (const dx of [-0.16, 0.16]) K.box(cx + dx - 0.015, y0 - 0.08, fl, cx + dx + 0.015, y1 + 0.02, fl + 0.03, 'floor', 0.2, C.steel);
  K.box(cx - 0.18, y0 + 0.02, fl + 0.03, cx + 0.18, y1 - 0.06, sz - 0.14, 'seat', -0.2, T.frame);
  // The cushion, stitched in three rolls, and its front bolster.
  K.box(x0, y0, sz - 0.14, x1, y1, sz - 0.02, 'seat', 0.04, tone);
  for (let i = 0; i < 3; i++) {
    const ya = lerp(y0 + 0.02, y1 - 0.02, i / 3), yb2 = lerp(y0 + 0.02, y1 - 0.02, (i + 1) / 3) - 0.01;
    K.box(x0 + 0.05, ya, sz - 0.02, x1 - 0.05, yb2, sz, 'seat', 0.10, i & 1 ? tone : T.seatDk);
  }
  K.box(x0, y1 - 0.02, sz - 0.14, x1, y1 + 0.04, sz + 0.02, 'seat', 0.0, T.seatDk);
  // The backrest, leaning back, in three rolls, and its bolsters.
  const bb = [cx, y0 - 0.06, sz + 0.02], bt = [cx, y0 - 0.16, P.backZ];
  const up = norm(sub(bt, bb)), R = [1, 0, 0], N = norm(cross(up, R));
  const bc = mul(add(bb, bt), 0.5), bl = Math.hypot(...sub(bt, bb)) / 2;
  K.obox(bc, R, up, N, P.seatHalf, bl, 0.05, 'seat', -0.06, tone);
  for (let i = 0; i < 3; i++) {
    const t = -0.7 + i * 0.6;
    K.obox(add(add(bc, mul(up, t * bl)), mul(N, 0.055)), R, up, N, P.seatHalf - 0.05, bl * 0.26, 0.012, 'seat', 0.02, i & 1 ? tone : T.seatDk);
  }
  for (const s of [-1, 1]) K.obox(add(bc, add(mul(R, s * (P.seatHalf - 0.03)), mul(N, 0.03))), R, up, N, 0.03, bl * 0.9, 0.05, 'seat', 0.0, T.seatDk);
  // The headrest, behind the eye, and never at it.
  const hc = add(bt, [0, -0.02, 0.12]);
  if (hc[2] + 0.1 < P.roof - 0.03) {
    for (const s of [-0.07, 0.07]) K.rod(add(bt, [s, 0, -0.02]), add(hc, [s, 0, -0.06]), 0.006, 'seat', 0.2, C.chrome, 0.05, 4);
    K.obox(hc, R, up, N, 0.13, 0.08, 0.045, 'seat', -0.02, tone);
  }
  // THE HARNESS: two shoulder straps over the top of the back, a lap belt, the buckle.
  const face = (p0) => add(p0, mul(N, 0.06));
  const shoulderTop = (s) => face(add(bt, [s * 0.07, 0, -0.03]));
  const lap = (s) => [cx + s * (P.seatHalf - 0.02), y0 + 0.08, sz + 0.03];
  const buckle = [cx, y0 + 0.16, sz + 0.05];
  for (const s of [-1, 1]) {
    const a = shoulderTop(s), mid = face(add(bc, [s * 0.06, 0, 0]));
    K.rod(a, mid, 0.022, 'seat', 0.02, T.harness, 0, 4);
    K.rod(mid, add(buckle, [s * 0.02, 0, 0.02]), 0.022, 'seat', 0.02, T.harness, 0, 4);
    K.rod(lap(s), add(buckle, [s * 0.03, 0, 0]), 0.022, 'seat', 0.02, T.harness, 0, 4);
  }
  K.rod(add(buckle, [0, 0, -0.02]), [cx, y1 - 0.04, sz + 0.02], 0.02, 'seat', 0.02, T.harness, 0, 4);   // the crotch strap
  K.obox(buckle, [1, 0, 0], [0, 0, 1], [0, -1, 0], 0.04, 0.035, 0.012, 'seat', 0.3, T.buckle);
}

// ── WHAT MOVES ───────────────────────────────────────────────────────────────
function muleFit(P, live, push) {
  const K = makeKit(push), L = live || {}, Y = layout(P), xC = Y.xC;
  const powered = L.powered !== false;
  const ias = Math.max(0, num(L.ias)), alt = Math.max(0, num(L.alt)), vsi = num(L.vsi), hdg = num(L.hdg);
  const rpm = clamp(num(L.rpm), 0, 1.05), vne = Math.max(40, num(L.vne, 160));
  const pitch = num(L.pitch), bank = num(L.bank);
  const fuel = clamp(num(L.fuel, 1) > 1 ? num(L.fuel) / 100 : num(L.fuel, 1), 0, 1);
  const hull = clamp(num(L.hull, 1) > 1 ? num(L.hull) / 100 : num(L.hull, 1), 0, 1);
  const thr = clamp(num(L.throttle), 0, 1), ail = clamp(num(L.stickX), -1, 1), elev = clamp(num(L.stickY), -1, 1);
  // Each engine's power lever and spool (cockpit.js splits them); the ganged pair without.
  const thrs = muleLevers(L), rpms = [0, 1].map((e) => clamp(num(L.rpms?.[e], rpm), 0, 1.05));
  const trim = clamp(num(L.trim), -1, 1), rud = clamp(num(L.rudder), -1, 1), flap = clamp(num(L.flapNotch), 0, 3);
  const hour = num(L.hour, 12), night = powered && (nightAt(hour));
  const oilT = L.oilTemp != null ? clamp(num(L.oilTemp) / 120, 0, 1) : (powered ? 0.35 + rpm * 0.3 : 0);
  // The panel's post lights are the PANEL switch. A view that does not send the switch (the
  // Modelshop) gets them at night, which is how the panel looked before it had one.
  const panelOn = powered && (L.panelLight != null ? !!L.panelLight : night);
  const glow = panelOn ? (night ? 0.55 : 0.3) : 0;
  // The ignition is the engine master, which is not the same as power: a dry tank or an EMP kills
  // the busbars with the key still on. Older payloads send only `powered`.
  const eng = L.engineOn != null ? !!L.engineOn : powered;
  // ⚠ NOT OFF THE RPM: `rpm` is the spooled throttle and reads 0 at idle, so "rpm low" would hold
  // the key at START for as long as you sat on the ramp. `starting` is the seconds after the key
  // was turned (cockpit.js), the time the start-up spool takes.
  const cranking = eng && !!L.starting;
  const dialO = (o) => ({ face: [20, 22, 26], bezel: T.bezel, tick: [232, 232, 226], ...o });
  const Pn = K.panel([0, P.dashY - 0.004, 0], [1, 0, 0], [0, 0, 1], 'dash', 0.2);
  const ink1 = [24, 24, 26];
  const glint = (x, z, R) => Pn.annulus(x, z, R * 0.82, R * 0.95, DIAL_GLINT, 1, 0.012, 6, 0.35 * Math.PI, 0.75 * Math.PI);
  const postLight = (x, z, R) => { if (glow) Pn.disc(x - R * 0.9, z + R * 0.9, 0.004, T.post, 1, 0.012, 6); };

  // ── BOTH SIX-PACKS ───────────────────────────────────────────────────────
  const six = (cx) => {
    const sx = (i) => cx + (i - 1) * Y.six.dx, R = Y.six.R, [z1, z2] = Y.six.z;
    Pn.dial(sx(0), z1, R, clamp(ias / (vne * 1.1), 0, 1), dialO({ ticks: 16, major: 4, arcs: [[0.25, 0.8, C.green], [0.8, 0.9, C.amber]], red: 0.9, name: 'KTS', nameH: 0.0085 }));
    Pn.attitude(sx(1), z1, R, powered ? pitch : 8, powered ? bank : 22);
    Pn.dial(sx(2), z1, R, (alt % 1000) / 1000, dialO({ a0: Math.PI / 2, sweep: TAU, ticks: 10, major: 1, frac2: (alt % 10000) / 10000, name: 'ALT', nameH: 0.0085 }));
    Pn.dial(sx(0), z2, R, clamp(0.5 + (powered ? bank : 0) / 90, 0, 1), dialO({ a0: Math.PI * 0.9, sweep: Math.PI * 0.8, ticks: 6, major: 3, name: 'TURN', nameH: 0.0085 }));
    Pn.compass(sx(1), z2, R, hdg);
    Pn.dial(sx(2), z2, R, clamp(0.5 + vsi / 4000, 0, 1), dialO({ a0: Math.PI, sweep: Math.PI * 1.8, ticks: 8, major: 2, name: 'VSI', nameH: 0.0085 }));
    for (let i = 0; i < 3; i++) for (const z of [z1, z2]) { glint(sx(i), z, R); postLight(sx(i), z, R); }
  };
  six(0);
  six(2 * xC);
  // The clock, left of the pilot's six, with its hour and minute hands.
  Pn.dial(-0.19, Y.six.z[0], 0.026, (hour % 12) / 12, dialO({ a0: Math.PI / 2, sweep: TAU, ticks: 12, major: 3, frac2: hour % 1, name: 'CLOCK' }));
  // Suction, beside the load meter: under the clock it was behind the wheel's left horn.
  Pn.dial(Y.side.x[1], Y.side.load, Y.side.R, clamp(powered ? 0.55 : 0, 0, 1), dialO({ ticks: 6, major: 3, arcs: [[0.4, 0.7, C.green]], name: 'VAC', nameH: 0.0085 }));

  // ── THE ENGINE COLUMN: left and right, side by side ──────────────────────
  // Each column reads its own engine: its lever (t) and its spool (r).
  const run = (e) => (powered ? rpms[e] : 0), tE = (e) => thrs[e];
  const rows = [
    { v: (e) => clamp(tE(e) * 0.88 * run(e) + e * 0.01, 0, 1), o: { arcs: [[0.1, 0.84, C.green]], red: 0.9 }, name: 'TORQ' },            // torque
    { v: (e) => clamp(run(e) * (0.62 + 0.34 * tE(e)) - e * 0.006, 0, 1), o: { arcs: [[0.72, 0.94, C.green]], red: 0.96 }, name: 'PROP' }, // prop rpm
    { v: (e) => clamp(run(e) ? 0.30 + tE(e) * 0.46 + e * 0.012 : 0, 0, 1), o: { arcs: [[0.25, 0.80, C.green]], red: 0.86 }, name: 'T5' },   // T5
    { v: (e) => clamp(run(e) ? 0.52 + tE(e) * 0.40 : 0, 0, 1) - e * 0.004, o: { arcs: [[0.5, 0.95, C.green]], red: 0.97 }, name: 'NG' },   // Ng
    { v: (e) => clamp(run(e) ? 0.12 + tE(e) * 0.7 : 0, 0, 1) + e * 0.006, o: { arcs: [[0.1, 0.9, C.green]] }, name: 'FF' },            // fuel flow
  ];
  rows.forEach((g, row) => Y.eng.x.forEach((x, e) => {
    Pn.dial(x, Y.eng.z[row], Y.eng.R, g.v(e), dialO({ ticks: 8, major: 2, ...g.o, name: g.name, nameH: 0.0085 }));
    postLight(x, Y.eng.z[row], Y.eng.R);
  }));
  // Oil pressure and temperature, a pair of strips an engine, under the load meter.
  for (let e = 0; e < 2; e++) {
    const x = Y.side.x[e], zb = Y.side.oil;
    Pn.bar(x - 0.012, zb, zb + 0.036, 0.006, powered ? 0.35 + run(e) * 0.5 : 0, C.green, 'P');
    Pn.bar(x + 0.012, zb, zb + 0.036, 0.006, oilT, oilT > 0.85 ? C.red : C.amber, 'T');
    Pn.text(e ? 'OIL 2' : 'OIL 1', x, zb - 0.0215, 0.0085, C.tick, 0.35 + glow, 0.004);
  }
  // FWD and AFT tank gauges, and the load meter.
  for (let i = 0; i < 2; i++) {
    const x = Y.side.x[i];
    Pn.dial(x, Y.side.fuel, Y.side.R, powered ? clamp(fuel * (i ? 0.96 : 1.04), 0, 1) : 0, dialO({ ticks: 4, major: 1, red: 0.1, a0: Math.PI * 1.1, sweep: Math.PI * 0.8, name: i ? 'AFT' : 'FWD', nameH: 0.0085 }));
    postLight(x, Y.side.fuel, Y.side.R); postLight(x, Y.side.load, Y.side.R);
  }
  Pn.dial(Y.side.x[0], Y.side.load, Y.side.R, powered ? 0.3 + thr * 0.25 : 0, dialO({ ticks: 6, major: 3, name: 'LOAD', nameH: 0.0085 }));   // the load meter
  // Where the trim and the flaps stand, a pointer over a lettered plate each.
  const xS = (Y.side.x[0] + Y.side.x[1]) / 2;
  const gauge = (z, a, b, name, fr, marks) => {
    Pn.rect(xS - 0.056, z - 0.008, xS + 0.056, z + 0.008, T.placard, 0.08 + glow * 0.5, 0.002);
    for (const m of marks) Pn.rect(xS + m * 0.026 - 0.0006, z - 0.003, xS + m * 0.026 + 0.0006, z + 0.006, ink1, 0, 0.003);
    Pn.fitText(a, xS - 0.044, z, 0.018, 0.0085, ink1, 0, 0.003);
    Pn.fitText(b, xS + 0.042, z, 0.024, 0.0085, ink1, 0, 0.003);
    Pn.rect(xS + fr * 0.026 - 0.0022, z - 0.0075, xS + fr * 0.026 + 0.0022, z + 0.0075, T.red, 0.3 + glow * 0.5, 0.004);
    Pn.fitText(name, xS, z - 0.0155, 0.09, 0.0085, C.tick, 0.35 + glow, 0.003);
  };
  gauge(Y.side.trim, 'DN', 'UP', 'TRIM', trim, [-1, 0, 1]);
  gauge(Y.side.flap, 'UP', 'FULL', 'FLAPS', flap / 3 * 2 - 1, [-1, -1 / 3, 1 / 3, 1]);

  // ── THE ANNUNCIATORS under the glareshield lip ───────────────────────────
  const An = K.panel([xC, P.dashY - 0.0035, Y.ann.z], [1, 0, 0], [0, 0, 1], 'dash', 0.1);
  const warn = [
    [fuel < 0.12, T.red], [!powered, T.red], [!!L.stall, T.red], [hull < 0.35, T.red],
    [!!L.bingo, T.amber], [powered && rpm < 0.25, T.amber], [flap > 0 && ias > vne * 0.6, T.amber], [oilT > 0.85, T.amber],
  ];
  // Each name is on its lens, since the strip has no room under it.
  const warnN = ['FUEL', 'BUS', 'STALL', 'HULL', 'BINGO', 'ENG', 'FLAPS', 'OIL T'];
  warn.forEach(([w, rgb], i) => {
    An.lamp(-0.105 + i * 0.030, 0, 0.0135, 0.0075, !!w, rgb);
    An.fitText(warnN[i], -0.105 + i * 0.030, 0, 0.025, 0.0072, w ? [30, 10, 6] : [150, 146, 140], 0, 0.008);
  });
  // The fire T-handles either side.
  for (const sd of [-1, 1]) {
    // Lit when that engine is burning; the hull is what the game has for that. They glowed with
    // the power before, which told you nothing.
    const fire = powered && hull < 0.2;
    An.rect(sd * 0.142 - 0.016, -0.009, sd * 0.142 + 0.016, 0.009, fire ? T.red : T.red.map((c) => c * 0.45), fire ? 1 : 0.05, 0.004);
    An.fitText(sd < 0 ? 'FIRE 1' : 'FIRE 2', sd * 0.142, 0, 0.0305, 0.0088, [240, 236, 226], 0.2, 0.006);
  }

  // ── THE RADIO STACK: COM, NAV, transponder, the altitude readout ──────────
  const r = Y.radio, unitZ = [r.z1 - 0.025, r.z1 - 0.07, r.z1 - 0.115];
  const strs = ['12190', '11770', String(1200 + (Math.round(hdg) % 7)).padStart(4, '0')];
  // Each unit's name where its tuning knobs were: the sim tunes nothing, so a knob would do nothing.
  const unitN = ['COM', 'NAV', 'XPDR'];
  unitZ.forEach((z, i) => {
    Pn.rect(r.x - r.w + 0.006, z - 0.019, r.x + r.w - 0.006, z + 0.019, [34, 36, 40], 0, 0.003);
    if (powered) Pn.digits(r.x - 0.088, z - 0.008, 0.016, strs[i], T.lcd, true);
    else Pn.rect(r.x - 0.088, z - 0.009, r.x - 0.01, z + 0.009, T.lcdBg, 0, 0.004);
    Pn.fitText(unitN[i], r.x + 0.068, z, 0.042, 0.011, [200, 200, 196], 0.4 + glow, 0.004);
  });
  if (powered) Pn.digits(r.x - 0.012, unitZ[2] - 0.008, 0.016, String(Math.round(alt / 100) % 1000).padStart(3, '0'), T.amber, false);
  panelGps(Pn, Y.gps.x, Y.gps.z, Y.gps.hw, Y.gps.hh, L);

  // ── ENGINE START, left of the clock ──────────────────────────────────────
  // ⚠ THE IGNITION IS ON THE PANEL IN FRONT OF YOU. The seat opens with the 2-D rows folded away,
  // so the ⏻ button is hidden and this room is the only control there is; it had no start in the
  // forward view at all (the Otter's start switches are overhead, behind your head) and its BAT
  // switch was wired to nothing, so the Mule could not be started from the seat.
  const S = Y.start, ink = [24, 24, 26];
  Pn.rect(S.x0, S.z0, S.x1, S.z1, T.panelDk, 0, 0.0015);
  Pn.rect(S.x0 + 0.008, S.z1 - 0.026, S.x1 - 0.008, S.z1 - 0.008, T.placard, 0.1 + glow * 0.5, 0.002);
  Pn.fitText('ENGINE START', (S.x0 + S.x1) / 2, S.z1 - 0.017, S.x1 - S.x0 - 0.03, 0.0095, ink, 0, 0.003);
  // The key: a chrome bezel, a black face, three detents lettered round it, and a grey bar knob with
  // a black index. It sits at OFF cold, is held at START while the engine spools, and drops back to ON.
  const [kx, kz] = S.key, kr = S.keyR;
  const keyA = !eng ? KEY_AT.off : (cranking ? KEY_AT.start : KEY_AT.on);
  Pn.torus(kx, kz, kr * 0.90, kr * 1.14, C.chrome, 0.1, 0.002, 24);
  Pn.disc(kx, kz, kr * 0.92, [16, 16, 18], 0, 0.003, 20);
  for (const [nm, a] of [['OFF', KEY_AT.off], ['ON', KEY_AT.on], ['START', KEY_AT.start]]) {
    Pn.spoke(kx, kz, a, kr * 1.16, kr * 1.40, 0.0011, C.white, 0.3 + glow, 0.003);
    Pn.text(nm, kx + Math.cos(a) * kr * 1.95, kz + Math.sin(a) * kr * 1.80, 0.0075, nm === 'START' ? T.amber : C.white, 0.35 + glow, 0.003);
  }
  const ka = Math.cos(keyA), kb = Math.sin(keyA);
  K.obox(Pn.pt(kx, kz, 0.011), add(mul(Pn.r, ka), mul(Pn.u, kb)), add(mul(Pn.r, -kb), mul(Pn.u, ka)), Pn.n,
    kr * 0.80, kr * 0.26, 0.008, 'dash', 0.2, [118, 120, 126], 0);
  Pn.spoke(kx, kz, keyA, kr * 0.30, kr * 0.78, 0.0016, [16, 16, 18], 0, 0.0195);
  // START (amber) while the starter turns the engine over; RUN (green) once it has caught.
  Pn.lamp(S.lamp.x[0], S.lamp.z, 0.013, 0.007, cranking, T.amber, 'START');
  Pn.lamp(S.lamp.x[1], S.lamp.z, 0.013, 0.007, eng && !cranking && powered, C.green, 'RUN');
  // The light circuits: the post lights, the landing lamps and the dome. They all draw off the engine.
  const swOn = { panel: panelOn, land: powered && !!L.landingLight, dome: !!(L.dome && powered) };
  // The names stand clear of the bat: hanging down, it lay across them.
  SW.forEach(([id, nm], i) => { const e = swOn[id] ? 1 : -1, x = S.sw.x[i], z = S.sw.z;
    Pn.annulus(x, z, 0.0050, 0.0090, T.bezel, 0.05, 0.004, 14);
    K.rod(Pn.pt(x, z, 0.003), Pn.pt(x, z + e * 0.007, 0.018), 0.0030, 'dash', 0.2, T.placard, 0.05, 8);
    K.rod(Pn.pt(x, z + e * 0.006, 0.016), Pn.pt(x, z + e * 0.0095, 0.024), 0.0048, 'dash', 0.2, T.placard, 0.05, 10);
    Pn.fitText(nm, x, z - 0.0335, 0.044, 0.0085, C.tick, 0.35 + glow, 0.004); });

  // ── THE CONTROL WHEELS: columns out of the floor ─────────────────────────
  // Two rigid parts, built at rest and moved (`K.posed`, interior-memo.js memoPosed): the column swings
  // about the x axis through its pivot with the elevator, and the wheel turns about `Nw` with the
  // ailerons and rides on the column's top. Rebuilt where they stood, they were new faces every frame
  // the stick moved.
  const wheel = (x) => {
    const f0 = yokeFrame(Y, x, 0), f = yokeFrame(Y, x, elev);
    K.posed('muleColumn', xfTurn(f0.piv, [1, 0, 0], clamp(elev, -1, 1) * COL.swing), wheelColumn, x);
    const R0 = [1, 0, 0], U1 = norm([0, -0.15, 1]), Nw = cross(R0, U1);
    K.posed('muleWheel', xfTurn(f0.hub, Nw, ail * 1.1, f.hub), wheelBody, x, glow);
  };
  // The column and its boot at rest (elevator 0).
  const wheelColumn = (x) => {
    const f = yokeFrame(Y, x, 0), a = f.axis;
    K.rod(f.piv, f.hub, 0.022, 'dash', 0.2, T.column, 0.02, 8);
    K.obox(f.piv, [1, 0, 0], a, norm(cross([1, 0, 0], a)), 0.05, 0.05, 0.04, 'dash', 0, [24, 24, 26]);   // the boot
  };
  // The wheel at rest (elevator 0, ailerons 0).
  const wheelBody = (x, glow) => {
    const f = yokeFrame(Y, x, 0);
    // ⚠ THE WHEEL STANDS UP IN FRONT OF YOU; IT IS NOT SQUARE TO THE COLUMN. The column leans back
    // only 17° off vertical, so a wheel square to it lay nearly flat, the horns pointing at the
    // pilot's chest like a bicycle's bars. The Otter's ram's horn stands on top of the column facing
    // you, leaning back a touch, and the ailerons turn it about the axis toward you.
    const R0 = [1, 0, 0], U1 = norm([0, -0.15, 1]), Nw = cross(R0, U1);
    const Rr = R0, Ur = U1;
    const W = (dx, dz) => add(add(f.hub, mul(Rr, dx)), mul(Ur, dz));
    // The Otter's wheel is a ram's horn: a bar across and two horns up, all one bent tube, with a hide
    // grip whipped round each horn.
    const at = (t) => {
      const s = Math.sign(t), a = Math.abs(t);
      if (a < 0.45) return W(s * a / 0.45 * 0.095, -0.036 + 0.003 * a);
      if (a < 0.72) { const k = (a - 0.45) / 0.27 * Math.PI / 2; return W(s * (0.095 + Math.sin(k) * 0.050), -0.0346 + (1 - Math.cos(k)) * 0.045); }
      const k = (a - 0.72) / 0.28; return W(s * (0.145 - 0.006 * k * k), 0.0104 + k * 0.105);
    };
    const run2 = (t0, t1, n) => Array.from({ length: n + 1 }, (_, i) => at(lerp(t0, t1, i / n)));
    K.tube(run2(-0.86, 0.86, 28), 0.0125, 'dash', 0.2, T.yoke, 0, { sides: 10, up: Nw });
    for (const sd of [-1, 1]) {
      K.tube(run2(sd * 0.735, sd, 9), (i) => [0.0150, 0.0172, 0.0178][Math.min(i, 2)] - (i > 7 ? 0.0025 * (i - 7) : 0), 'dash', 0.1, T.grip, 0, { sides: 10, up: Nw, flat: 1.12 });
      K.rod(at(sd * 0.725), at(sd * 0.74), 0.0168, 'dash', 0.2, T.lever, 0, 14);
    }
    // The hub: a dark boss where the column meets the bar, with the type's name on a plate. It was a
    // 9 cm tan block with a blank plate on it, which from the seat covered the switch row behind it.
    // ⚠ ITS FACE STANDS PROUD OF THE COLUMN: the column's 22 mm radius ends at the hub point, and a
    // plate any nearer than that had the column's top drawn across its middle letters.
    K.obox(add(W(0, -0.012), mul(Nw, 0.006)), Rr, Ur, Nw, 0.032, 0.020, 0.020, 'dash', 0.2, [44, 44, 48], 0.02);
    const Hp = K.panel(add(W(0, -0.012), mul(Nw, 0.0265)), Rr, Ur, 'dash', 0.1);
    Hp.rect(-0.024, -0.0095, 0.024, 0.0095, T.placard, 0.05 + glow * 0.3, 0.001);
    Hp.fitText('MULE', 0, 0, 0.040, 0.011, ink, 0, 0.002);
  };
  wheel(0);
  wheel(2 * xC);

  // ── THE PEDALS: hung from the floor ahead, with toe brakes ───────────────
  for (const [cx] of [[0], [2 * xC]]) for (const s of [-1, 1]) {
    const press = clamp(s < 0 ? -rud : rud, 0, 1);
    pedal(K, [cx + s * 0.11, 1.02, P.mule.zF + 0.34], 0.045, 0.22, press, [34, 34, 38]);
  }

  // ── THE QUADRANT: power, prop and fuel, two of each, and the flap lever ─────
  // Each lever is built standing up and swung as one piece.
  const q = Y.quad, c = Y.con;
  const lever = (i, x, v, rgb) => K.posed('muleLever', xfTurn([xC + x, q.y, q.z], [1, 0, 0], -leverAng(Y, v)), leverBody, i, x, rgb);
  const leverBody = (i, x, rgb) => {
    const tip = [xC + x, q.y, q.z + q.len], X1 = [1, 0, 0], Y1 = [0, 1, 0], Z1 = [0, 0, 1];
    K.obox([xC + x, q.y, q.z + q.len / 2 + 0.01], X1, Z1, Y1, 0.0028, q.len / 2 - 0.012, 0.007, 'dash', 0.1, T.lever, 0);
    // By feel: the power levers wear a barrel, the props a fluted knob, the fuel levers a square cap,
    // and the flap lever a little wing.
    if (i < 2) {
      K.rod(add(tip, [-0.015, 0, 0]), add(tip, [0.015, 0, 0]), 0.0145, 'dash', 0.1, rgb, 0, 16);
      K.rod(add(tip, [-0.0156, 0, 0]), add(tip, [0.0156, 0, 0]), 0.0075, 'dash', 0.2, T.placard, 0.05, 12);
    } else if (i < 4) {
      K.rod(add(tip, [0, 0, -0.013]), add(tip, [0, 0, 0.009]), 0.0118, 'dash', 0.1, rgb, 0, 14);
      K.rod(add(tip, [0, 0, 0.009]), add(tip, [0, 0, 0.014]), 0.0088, 'dash', 0.2, rgb, 0, 14);
      K.rod(add(tip, [0, 0, -0.004]), add(tip, [0, 0, -0.001]), 0.0126, 'dash', 0.1, T.stack, 0, 14, false);
    } else if (i < 6) K.obox(tip, X1, Z1, Y1, 0.0115, 0.0125, 0.0115, 'dash', 0.1, rgb, 0);
    else {
      K.obox(tip, X1, Z1, Y1, 0.0215, 0.0055, 0.013, 'dash', 0.2, rgb, 0);
      K.rod(add(tip, [-0.0215, 0.012, 0]), add(tip, [0.0215, 0.012, 0]), 0.0056, 'dash', 0.2, rgb, 0, 10);
    }
  };
  // ⚠ THE PROP AND FUEL LEVERS ONLY SHOW. The sim has no prop pitch or fuel cut-off to give them: they
  // stand forward while there's power and drop back without it.
  lever(0, q.xs[0], thrs[0], T.knobPwr); lever(1, q.xs[1], thrs[1], T.knobPwr);
  lever(2, q.xs[2], powered ? 1 : 0.15, T.knobProp); lever(3, q.xs[3], powered ? 1 : 0.15, T.knobProp);
  lever(4, q.xs[4], powered ? 1 : 0, T.knobFuel); lever(5, q.xs[5], powered ? 1 : 0, T.knobFuel);
  lever(6, q.flap, 1 - flap / 3, T.knobFlap);

  // ── THE ELEVATOR TRIM WHEEL on the pedestal's left cheek ─────────────────
  const trimBody = () => {
    const tw = Y.trim, o = (x, a, r) => add(tw.c, [x, Math.cos(a) * r, Math.sin(a) * r]);
    K.torus(tw.c, [0, 1, 0], [0, 0, 1], tw.r, 0.0095, 28, 'dash', 0.2, T.yoke, 0);
    K.rod(add(tw.c, [-0.003, 0, 0]), add(tw.c, [0.003, 0, 0]), tw.r - 0.004, 'dash', 0.1, T.quadDk, 0, 24);
    K.rod(add(tw.c, [-0.010, 0, 0]), add(tw.c, [0.010, 0, 0]), 0.014, 'dash', 0.2, T.lever, 0, 14);
    // Five holes in the web, and a white mark on the rim every fifth of a turn, one of them red.
    for (let i = 0; i < 5; i++) {
      const a = i * TAU / 5;
      K.rod(o(-0.0036, a + 0.63, 0.036), o(0.0036, a + 0.63, 0.036), 0.010, 'dash', -0.2, T.dark, 0, 12);
      K.rod(o(0, a, tw.r - 0.0085), o(0, a, tw.r + 0.0101), 0.0042, 'dash', 0.3, i ? T.placard : T.knobFuel, 0.05, 6);
    }
  };
  K.posed('muleTrim', xfTurn(Y.trim.c, [1, 0, 0], trim * 3.2), trimBody);

  // ── THE OVERHEAD BREAKER PANEL aft ───────────────────────────────────────
  // ⚠ BREAKERS, NOT SWITCHES. This was eighteen toggles thrown in a fixed pattern, none of them
  // clickable and three of them labelled as starters: a second start panel that did nothing. Nobody
  // works a breaker in flight, so a bank of them asks for no click. The two lamps tell the truth.
  // ⚠ A CEILING IS LETTERED FOR THE WAY YOU FACE TO READ IT. Text reads true only when the panel's
  // across × up points at the eye, which for anything overhead means DOWN; across +x with up +y points
  // up, and every label under the roof read mirrored. This panel is behind your head, so you read it
  // turned round: across is -x and up is forward. The quadrant ahead is the other pair (muleStatic).
  const Ov = K.panel([xC, -0.18, c.zb - 0.002], [-1, 0, 0], [0, 1, 0], 'hdr', -0.1);
  Ov.rect(-0.084, -0.16, 0.126, 0.105, T.quadDk, 0, 0.001);
  Ov.fitText('CIRCUIT BREAKERS', 0.021, 0.09, 0.19, 0.009, C.tick, 0.3 + glow, 0.003);
  const ovN = [['STRT 1', 'STRT 2', 'IGN 1', 'IGN 2', 'BOOST 1', 'BOOST 2'],
               ['PITOT', 'DEICE', 'WSHLD', 'PROP', 'INST', 'FAN'],
               ['PANEL', 'FLOOD', 'CABIN', 'LOGO', 'WING', 'STROBE']];
  for (let row = 0; row < 3; row++) for (let i = 0; i < 6; i++) {
    const u = -0.064 + i * 0.034, v = 0.05 - row * 0.062;
    Ov.disc(u, v, 0.0068, [12, 12, 14], 0, 0.002, 10);
    Ov.knob(u, v, 0.0046, 0.007, [34, 34, 37], 0);
    Ov.fitText(ovN[row][i], u, v - 0.0145, 0.031, 0.0068, C.tick, 0.3 + glow, 0.003);
  }
  Ov.lamp(-0.025, -0.13, 0.012, 0.006, cranking, T.amber, 'START 1');
  Ov.lamp(0.07, -0.13, 0.012, 0.006, cranking, T.amber, 'START 2');
  // The dome lamp's lens: its switch is on the panel, by the ignition.
  const dome = !!(L.dome && powered);
  K.box(Y.dome[0] - 0.045, Y.dome[1] - 0.045, Y.dome[2] - 0.026, Y.dome[0] + 0.045, Y.dome[1] + 0.045, Y.dome[2] - 0.02, 'hdr', 0.3, dome ? [255, 238, 200] : [110, 108, 100], dome ? 1 : 0);
  // A red map light on each side of the console, lit at night.
  for (const s of [-1, 1]) K.box(xC + s * 0.135 - 0.01, 0.04, c.zb + 0.01, xC + s * 0.135 + 0.01, 0.08, c.zb + 0.03, 'hdr', 0.3, night ? [255, 70, 50] : [70, 30, 26], night ? 1 : 0);

  // Contact shadows for the moving parts that stand on something.
  contactShadow(K, [0, 0.62, P.mule.zF], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.07, 0.09);
  contactShadow(K, [2 * xC, 0.62, P.mule.zF], [1, 0, 0], [0, 1, 0], [0, 0, 1], 0.07, 0.09);

  hotspotHalo(K, muleHotspots(P, L), L);
}

// The palette, for the livery cabin retint (interior-shell.js CABIN_WALLS).
export { T as MULE_TRIM };
