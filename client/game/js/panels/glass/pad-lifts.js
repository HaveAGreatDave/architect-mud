// A ROOFTOP PAD'S LIFT, SEEN FROM ANYWHERE (docs/proposals/pad-lifts.md): the street, a cockpit, a truck, a boat. The roof
// parts under the aircraft, she goes down the shaft as herself, and it closes over her; brought back, the same backwards.
//
// `padLiftsOnto` runs once at the top of every paint (windshield.js paintWindshield), so every seat has it and no seat has
// to know about it. It does three things:
//   · the hole: which shafts are open this frame (gl/pad-well.js), for the building, its marking and the rooms under it
//   · the aircraft: added to the view's contacts at the height she's got to, so she's drawn as any aircraft is
//   · a list of what `drawPadLifts` puts in the frame's solids: the leaves, the shaft, the platform and the glass
// The shape and the clock are client/shared/pad-lift.js, the same as the pad you're stood on (room-hoist.js). That one draws
// its own, so its entry comes marked `own` with only a hole (freelook-view.js owPadLifts).
//
// Which pads are moving comes with the view (`v.padLifts`) on foot, where a worker paints; every other seat reads the page's
// own feed (world-feed.js padLifts).
import { PAD_LIFT, PAD_PAINT, liftAt, liftFaces, liftHole, shaftFor, feetAt } from '../../../../shared/pad-lift.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { hoverStreetMul } from '../../../../shared/hover-bikes.js';
import { setPadWells } from '../gl/pad-well.js';
import { groundLiftFaces, groundHole } from './ground-lift.js';
import { padLifts } from '../world-feed.js';

// The lift stands this far off the deck, tiles: clear of the roof's own top so the two don't fight for the same depth, and
// under the painted marking, which hides it until the hole is cut
const EPS = 0.003;
// what the hole takes over the deck: the marking (FACE_EPS over it) and nothing that stands on it
const OVER = 0.012;
const REACH = 16;
const _z = new Map();   // pad -> its deck's height, tiles, once the model could say
// The pads whose lift is in the solids as they stand. ⚠ A hole is cut only over one of these: on foot the solids come from
// the last full build and the holes are set every frame, so over a pad not in yet you'd see through the building. And the
// build may be another thread's, whose list comes with it (`H.held`), not this one's.
const _in = new Set();
export const padLiftsIn = () => [..._in];
const keyOf = (e) => e.x.toFixed(3) + ',' + e.y.toFixed(3);

const cellAt = (v, x, y) => { const map = v.map, C = v.mapCenter, n = map ? (map.length - 1) / 2 : 0; return map && C ? map[Math.round(y) - C.y + n]?.[Math.round(x) - C.x + n] : null; };
const deckZ = (H, v, x, y) => {
  const key = x.toFixed(3) + ',' + y.toFixed(3), had = _z.get(key);
  if (had !== undefined) return had;
  if (!v.map || !v.mapCenter) return null;
  const gx = Math.round(x), gy = Math.round(y), cell = cellAt(v, x, y);
  if (cell?.cv) return 0;   // one hidden in the ground (glass/ground-lift.js)
  const z = cell ? H.topZ(gx, gy, cell, x, y) : 0;
  if (!(z > 0)) return null;
  _z.set(key, z);
  return z;
};

/** The view with its moving pads worked out for this frame, and their holes set. `H`: { topZ, fit, held } from windshield.js. */
export function padLiftsOnto(v, H, now = Date.now()) {
  const list = v ? (v.padLifts !== undefined ? v.padLifts : padLifts(now, v.contacts)) : null;
  const stood = v?.contacts?.some((c) => c && c.pad);
  if (!v?.mapCenter || !(list?.length || stood)) { setPadWells(null); return v; }
  const ox = v.mapCenter.x + (v.mapOffset?.x || 0), oy = v.mapCenter.y + (v.mapOffset?.y || 0);
  const wells = [], holes = [], draws = [], gone = new Set(), add = [], held = H.held?.(v), inPicture = (k) => (held ? held.includes(k) : _in.has(k));
  let own = null;
  for (const e of list || []) {
    if (Math.max(Math.abs(e.x - ox), Math.abs(e.y - oy)) > REACH) continue;
    if (e.own) {
      own = e;
      if (e.hole) wells.push({ x: e.x - ox, y: e.y - oy, r: e.hole.r, z1: e.z + OVER, z0: e.z - e.hole.down });
      continue;
    }
    const u = (now - e.t0) / e.ms, up = e.dir === 'up', cov = !!cellAt(v, e.x, e.y)?.cv, P = cov ? { ...liftAt(e.dir, u), spin: 0 } : liftAt(e.dir, u);   // (in the ground, nothing turns)
    if (e.id != null && u >= 1 && !up) { gone.add(e.id); continue; }   // the last feed may still have her on the roof
    const z = deckZ(H, v, e.x, e.y);
    if (z == null) continue;
    const R = e.r || PAD_LIFT.R, fit = e.look?.cls ? H.fit(e.look.cls, hoverStreetMul(e.look.cls), R / TILE_M) : null;
    const depth = shaftFor(fit ? fit.tall * TILE_M : 0);
    // from under the deck there's only the roof to see: a shaft drawn for an eye down there hangs out of the ceiling of the
    // showroom it's stood in, or shows through its windows
    const under = Number.isFinite(v.freeCam?.z) && v.freeCam.z < z;
    if (P.moving && cov) {
      const cut = inPicture(keyOf(e)) ? groundHole(P, R, e.x, e.y) : null;
      if (cut) holes.push(cut);
      draws.push({ key: keyOf(e), x: e.x - v.mapCenter.x, y: e.y - v.mapCenter.y, z: 0, hdg: 0, P, R, depth, ground: true });
    } else if (P.moving && !under) {
      const hole = liftHole(P, R, depth);
      if (hole && inPicture(keyOf(e))) wells.push({ x: e.x - ox, y: e.y - oy, r: hole.r / TILE_M, z1: z + OVER, z0: z - hole.down / TILE_M });
      draws.push({ key: keyOf(e), x: e.x - v.mapCenter.x, y: e.y - v.mapCenter.y, z: z + EPS, hdg: e.hdg || 0, P, R, depth, paint: e.paint || PAD_PAINT });
    }
    if (!fit) continue;
    // once she's up and the feed has her itself, or whoever's painting this is in her, she's theirs to draw
    const here = v.contacts?.some((c) => c && c.id === e.id), mine = !v.hideOwnShip && Math.hypot(e.x - ox, e.y - oy) < 0.25;
    if ((u >= 1 && here) || mine) continue;
    gone.add(e.id);
    // (down the shaft, under leaves that have met, there's nothing to see)
    if (P.open < 0.001 && P.rise < 0.5) continue;
    if (under && feetAt(P, depth) < (v.interiorInside ? -0.02 : -0.5 * fit.tall * TILE_M)) continue;
    add.push(standing({ id: e.id, cls: e.look.cls, armed: !!e.look.armed, livery: e.look.livery }, e.x - ox, e.y - oy, z + EPS + feetAt(P, depth) / TILE_M, (e.hdg || 0) + P.spin * 180 / Math.PI, fit));
  }
  let contacts = v.contacts;
  if (gone.size || stood || add.length) {
    contacts = [];
    for (const c of v.contacts || []) {
      if (!c || !gone.has(c.id)) {
        if (!c?.pad) { contacts.push(c); continue; }
        // one standing on a roof pad: at the deck's height, and not where the room you're in has her on its own stand
        const x = ox + c.dx, y = oy + c.dy;
        if (own && Math.hypot(own.x - x, own.y - y) < 0.2) continue;
        const z = deckZ(H, v, x, y);
        if (z != null) contacts.push(standing(c, c.dx, c.dy, z + EPS, c.hdg || 0, H.fit(c.cls, hoverStreetMul(c.cls), c.pad / TILE_M)));
      }
    }
    contacts.push(...add);
  }
  wells.sort((a, b) => a.x * a.x + a.y * a.y - b.x * b.x - b.y * b.y);
  setPadWells(wells);
  return { ...v, contacts, padDraws: draws.length ? draws : null, ...(holes.length ? { groundHoles: [...(v.groundHoles || []), ...holes] } : null) };
}

// An aircraft with her feet at `z` and the middle of her over (dx, dy), which is where she turns about. `noShade`: her
// shadow would be laid on the street under the building
const DEG = Math.PI / 180;
const standing = (c, dx, dy, z, hdg, fit) => ({ ...c, dx: dx - Math.sin(hdg * DEG) * fit.mid, dy: dy + Math.cos(hdg * DEG) * fit.mid, rng: Math.hypot(dx, dy),
  hdg: ((hdg % 360) + 360) % 360, pitch: 0, bank: 0, vs: 0, ias: 0, alt: 0, altDiff: 0, groundZ: z, sizeMul: fit.mul, band: 'ground', onGround: true, parked: true, empty: true, noShade: true,
  power: 0, propPhase: 0.4, propSpin: 0, propDisc: 0, lights: false });   // nobody's running her: rotors stopped, lamps out

const KEY = (() => { const l = Math.hypot(0.32, 0.85, -0.42); return [0.32 / l, 0.85 / l, -0.42 / l]; })();
const RGB = new Map();
const rgbOf = (h) => { let c = RGB.get(h); if (!c) RGB.set(h, c = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))); return c; };

/** Put this frame's lifts in `sink` (windshield.js BAY_SINK, the window's frame). `night` 0 day .. 1 night. */
export function drawPadLifts(v, sink, night, now = Date.now()) {
  if (!sink) return;
  _in.clear();
  if (!v.padDraws) return;
  const day = 1 - 0.62 * night, blink = Math.floor(now / 350) % 2 === 0;
  for (const d of v.padDraws) {
    _in.add(d.key);
    const s = Math.sin(d.hdg * DEG), c = Math.cos(d.hdg * DEG), k = 1 / TILE_M;
    // x is her right and z her nose (pad-lift.js); a heading is clockwise from north, and y runs south
    const put = (p) => [d.x + (c * p[0] + s * p[2]) * k, d.y + (s * p[0] - c * p[2]) * k, d.z + p[1] * k];
    for (const f of d.ground ? groundLiftFaces(d.P, d) : liftFaces(d.P, { R: d.R, depth: d.depth, paint: d.paint, guard: true, blink })) {
      const n = [c * f.n[0] + s * f.n[2], s * f.n[0] - c * f.n[2], f.n[1]], base = rgbOf(f.c);
      if (f.m === 'glass') { sink.push({ p: f.p.map(put), rgb: base.map((x) => x * (0.5 + 0.5 * day) | 0), a: 0.2, n, amb: true, tex: -4, film: true }); continue; }
      let lit = f.glow ? f.k : f.k * day * (0.66 + 0.38 * Math.max(0, n[0] * KEY[0] + n[2] * KEY[1] + n[1] * KEY[2]));
      if (f.c === d.paint) lit += (0.95 - lit) * night;   // a deck's lettering is lit after dark, and so is a leaf's
      sink.push({ p: f.p.map(put), rgb: base.map((x) => Math.min(255, x * lit) | 0), a: 1, n });
    }
  }
}
