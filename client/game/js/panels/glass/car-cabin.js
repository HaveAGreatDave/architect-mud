// THE INSIDE OF A HOVER CAR, SEEN FROM THE STREET (docs/proposals/hover-cars.md).
//
// A parked car near you shows its own cockpit: the room you sit down in (client/shared/interior-<id>.js), with
// its seats, dash and wheel, through the glass and through the open door. Nothing here is a model of an interior:
// the profile's room is asked for once, its faces are put back in the body's own frame, and what belongs to each
// door is kept apart so it can swing with it. windshield.js (carCabinDraw) keeps the three lists on the GPU and
// moves them with the car.
//
// Everything is in the model's units (f fore, g right, h up), as the mesh is; `lp` is the same points in metres,
// for the surface grain.
import { shellProfileFor } from '../../../../shared/interior-shell.js';
import { TEXTURE } from '../../../../shared/interior-kit.js';
import { meshTexKind } from '../../../../shared/vehicle-mesh.js';

// Lettering, screw heads and needles are a few millimetres across. From the pavement they're under a pixel, and
// they're most of a dash's faces.
const SMALL = 1.2e-4;   // square metres
const PARKED = { door: 0, hour: 12, powered: true, throttle: 0, rpm: 0, fuel: 1, hull: 1 };

const areaOf = (p) => {
  let x = 0, y = 0, z = 0;
  for (let i = 1; i + 1 < p.length; i++) {
    const a = p[0], b = p[i], c = p[i + 1];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    x += uy * vz - uz * vy; y += uz * vx - ux * vz; z += ux * vy - uy * vx;
  }
  return Math.hypot(x, y, z) / 2;
};

const MADE = new Map();
// { room, doors: { 1: right, -1: left } }, each a list of { p, n, rgb, k, emis, tex, lp, low }; null for anything
// without such a room. `low` is how near the floor a face is, 0 at it and 1 from half a metre up.
export function carCabin(cls) {
  if (MADE.has(cls)) return MADE.get(cls);
  const P = shellProfileFor(cls), D = P && (P.hc || P.mr);
  if (!D) { MADE.set(cls, null); return null; }
  const m = D.m, x0 = D.X(0), y0 = D.Y(0), z0 = D.Z(0), out = { room: [], doors: { 1: [], [-1]: [] } };
  const on = new Map();
  for (const s of [1, -1]) for (const f of D.doorFaces[s]) on.set(f.p, s);
  P.room(P, { ...PARKED }, (faces, tone, k, fwd, rgb, emis) => {
    if (!rgb) return;
    const t = TEXTURE.get(rgb), kind = t ? meshTexKind(t) : 0, e = emis || 0;
    for (const f of faces) {
      if (!f.p || f.p.length < 3 || (areaOf(f.p) < SMALL && e < 0.4)) continue;
      const s = on.get(f.p), z = f.p.reduce((a, q) => a + q[2], 0) / f.p.length, n = f.n || [0, 0, 1];
      (s ? out.doors[s] : out.room).push({
        p: f.p.map((q) => [(q[1] - y0) / m, (q[0] - x0) / m, (q[2] - z0) / m]), n: [n[1], n[0], n[2]], rgb, k: k || 0, emis: e,
        lp: f.p.map((q) => [q[0], q[1], q[2]]), tex: kind > 0 ? kind + 40 : 0, low: Math.max(0, Math.min(1, (z - D.zF) / 0.5)),
      });
    }
  }, true);
  MADE.set(cls, out);
  return out;
}

// The colour of one of its faces, 0..255: a room lit by its own windows, brightest on what faces up and dim in the
// footwells. `day` is how much light there is outside, and `lamp` the cabin's own, which comes on with the door.
export function cabinRgb(q, day, lamp) {
  const up = Math.max(0, q.n[2]), side = Math.abs(q.n[1]), ao = 0.62 + 0.38 * q.low;
  const sky = (0.44 + 0.34 * up + 0.12 * side) * day, dome = (0.30 + 0.45 * up + 0.10 * side) * lamp;
  const s = (sky + dome) * ao * (1 + q.k * 0.7), e = Math.min(1, q.emis);
  return q.rgb.map((c, i) => Math.max(0, Math.min(255, Math.round(c * (s * (i === 2 && lamp ? 1 - 0.18 * lamp : 1) + e * 0.9)))));
}
