// STREET DOORS: the door in a building's doorway, for somebody on foot outside it.
//
// The street view on foot (freelook-view.js) hands the frame `v.streetDoors`: each door's tile, the way its front
// faces, its kind (client/shared/street-door.js DOOR_KINDS), the doorway as glass/doorway-measure.js read it off the
// model (where it is along the front, the plane the leaves stand in and the one behind them, its half-width, sill
// and head, in tiles), how it looks, and how far open it is now (0 shut, 1 open). Nothing here decides anything.
// See docs/reference/street-doors.md.
//
// ⚠ DECALS, NOT MASS, for the reason the Clone Facility's doors are: an arm's mass and flats are captured once at a
// frozen clock, and these move with where somebody is standing, which no clock knows. So the model keeps its own
// still door, and this covers it. Drawn from `drawWorldObjects` with the sinks open, depth-tested like any decal.
//
// ⚠ ONE DOOR, NOT TWO. Three things make sure nothing of the model's door shows round or through this one:
//   1. The doorway is the model's own (windshield.js markDoorway), so the leaves fill exactly the opening it drew.
//   2. Behind the leaves the opening is filled: by the room itself where the GPU draws it through the doorway
//      (gl/interiors.js portals, `portals` here), and otherwise by a backing card, the lobby's dim or the dark. Both
//      stand on the doorway's `back` plane, in front of the model's glazing and leaves, and are pulled toward the eye.
//   3. A leaf that swings in goes behind that plane, where the backing would hide it. So every leaf corner is moved
//      along its own line of sight onto the leaves' plane: the same place on the screen, in front of the backing.
const BACK_PULL = 0.035, LEAF_PULL = 0.05, LAYER = 0.0008;
// GAP is per leaf, in tiles: 0.004 was 7 cm a leaf, a 14 cm black slot down the middle of a pair
const GAP = 0.0008, SILL = 0.04, HEAD = 0.94, STILE = 0.06;
// a fanlight takes the doorway's head from FAN_AT up; a runner lies RUNNER_Z off the pavement, RUNNER_OUT (tiles) out
// (or the door's own runner_m, metres). Each layer of it sits a step higher rather than pulled harder toward
// the eye: a big pull on a ground decal slides it about as you walk, and it clipped and flashed.
const FAN_AT = 0.78, RUNNER_Z = 0.003, RUNNER_STEP = 0.0005, RUNNER_PULL = 0.008, RUNNER_OUT = 0.13;
// a revolving door's turn while somebody is at it, radians a second
const REV_SPEED = 1.1;
// a hinged glass leaf's frame stands this far (metres) either side of its glass
const LEAF_TH = 0.035;
// from inside, how far (tiles, 7 cm) the leaves stand out past their plane into the lobby wall's depth (drawStreetDoors)
const IN_BACK = (2 * LEAF_TH) / TILE_M;
// and how far past the lobby's doorway they run behind its frame (6 cm)
const IN_LAP = 0.06 / TILE_M;

import { emitDecoFill } from '../windshield.js';
import { DOOR_KINDS } from '../../../../shared/street-door.js';
import { doorLeaves, slid, isDoorStyle, doorFrameOf } from '../../../../shared/door-styles.js';
import { TILE_M } from '../../../../shared/world-scale.js';
import { promptInkNow } from '../gl/house-style.js';

// The kind to draw: the server's, else what the old door record said (a glass pair, or a door that isn't glass, with or
// without its grille).
function kindOf(d) {
  if (d.look?.kind && DOOR_KINDS[d.look.kind]) return d.look.kind;
  if (d.kind && DOOR_KINDS[d.kind]) return d.kind;
  if (d.bars) return d.look?.bars ? 'grille' : 'hololock';
  return d.swing ? 'swing' : 'sliding';
}

const DOOR_FAR = 3;   // tiles from the eye, about 54 m: past it a Stage door is the model's own (drawStreetDoors)
// ── THE MODEL'S OWN DOOR, LEFT OUT WHERE THIS ONE STANDS ──
// (David, 2026-12-12) The backing and the leaves covered the model's still door, but its glazing, lobby and leaves
// still showed round them and through them as you came up. So every door this file draws takes a box out of the
// building's mass in the facade shader (gl/context.js uDoorA..C): the doorway's width, sill to head, from just behind
// its back plane to just out past its leaves' plane. The surround outside the opening stays the model's. Past
// DOOR_FAR, or a door with the model's own leaves (`look.own`), the model's door is the door and nothing is cut.
// In the frame the corners here are in; at most DOOR_CUT_MAX, nearest first.
export const DOOR_CUT_MAX = 4;
const CUT_IN = 0.012, CUT_OUT = 0.008;   // tiles behind the back plane and out past the leaves' (about 22 cm and 14 cm)
export function streetDoorCuts(cam, v) {
  const doors = v.streetDoors;
  if (!doors || !doors.length || !v.mapCenter) return null;
  const ox = v.mapCenter.x + ((v.mapOffset && v.mapOffset.x) || 0), oy = v.mapCenter.y + ((v.mapOffset && v.mapOffset.y) || 0);
  const eye = Number.isFinite(cam.fx) && Number.isFinite(cam.EH) ? [cam.fx - (cam.back || 0) * (cam.sinh || 0), cam.fy + (cam.back || 0) * (cam.cosh || 0), cam.EH] : null;
  const out = [];
  for (const d of doors) {
    const E = d.E;
    if (!E || !(d.half > 0.01) || !(d.top > 0.01) || d.look?.own) continue;
    const cx = d.cx || 0, x = d.x - ox, y = d.y - oy, mx = x + cx * E[1] + d.plane * E[0], my = y - cx * E[0] + d.plane * E[1];
    let r = 0;
    if (eye) { const mz = ((d.sill || 0) + d.top) / 2; r = (mx - eye[0]) ** 2 + (my - eye[1]) ** 2 + (mz - eye[2]) ** 2; if (r > DOOR_FAR * DOOR_FAR) continue;
      // one behind you takes nobody's place: at most DOOR_CUT_MAX are cut
      if (cam.rawF && cam.rawF(mx, my, mz) < -2 * d.half) continue; }
    const back = Math.min(d.back ?? d.plane, d.plane);
    // a: the tile's middle and the way its front faces; b: along (middle, half), out (from, to); c: sill, head
    out.push({ r, a: [x, y, E[0], E[1]], b: [cx, d.half, back - CUT_IN, d.plane + CUT_OUT], c: [(d.sill || 0) - 0.002, d.top] });
  }
  if (!out.length) return null;
  out.sort((p, q) => p.r - q.r);
  return out.slice(0, DOOR_CUT_MAX);
}
// ── WHICH DOORS SHOW THEIR ROOMS ──
// The doorways the GPU draws the rooms through (gl/interiors.js drawPortals), as a Set of tiles, or null. `has(tile)`:
// whether that building has rooms here to draw.
// ⚠ ONE ANSWER FOR THREE ASKERS: the portals (windshield.js streetPortals), the leaves' backing below, and the street's
// build worker, which holds no rooms and bakes the leaves into its picture. It used to ask its own empty list, so it
// painted the backing, a slab of plain colour, over every doorway that had a room drawn behind it (2026-12-16). Only a
// door the model's own has been cut out for (streetDoorCuts) can be seen through, and only this near: past it a
// building's rooms are flat boxes, so the doorway keeps its dim backing behind the leaves.
export const DOOR_ROOM_FAR = 1.8;
export function doorRooms(cam, v, has) {
  const ox = v.mapCenter ? v.mapCenter.x + ((v.mapOffset && v.mapOffset.x) || 0) : 0, oy = v.mapCenter ? v.mapCenter.y + ((v.mapOffset && v.mapOffset.y) || 0) : 0;
  const out = new Set(), open = new Set((v.streetDoors || []).filter((d) => d.look?.through).map((d) => d.x + ',' + d.y));   // a yard's gate is open to the model behind it
  for (const c of streetDoorCuts(cam, v) || []) {
    const tile = Math.round(c.a[0] + ox) + ',' + Math.round(c.a[1] + oy);
    if (c.r <= DOOR_ROOM_FAR * DOOR_ROOM_FAR && !open.has(tile) && has(tile)) out.add(tile);
  }
  return out.size ? out : null;
}
export function drawStreetDoors(ctx, cam, v, now, night, portals = null) {
  const doors = v.streetDoors;
  if (!doors || !doors.length || !v.mapCenter) return;
  const ox = v.mapCenter.x + ((v.mapOffset && v.mapOffset.x) || 0);
  const oy = v.mapCenter.y + ((v.mapOffset && v.mapOffset.y) || 0);
  // the eye, in the frame the corners are in (emitDecoFill's sum), for the leaves' projection onto their plane
  const eye = Number.isFinite(cam.fx) && Number.isFinite(cam.EH) ? [cam.fx - (cam.back || 0) * (cam.sinh || 0), cam.fy + (cam.back || 0) * (cam.cosh || 0), cam.EH] : null;
  const glass = night ? ['rgb(206,204,198)', 'rgb(140,138,132)'] : ['rgb(170,168,162)', 'rgb(80,78,74)'];
  const rail = night ? 'rgb(96,84,62)' : 'rgb(122,104,74)';
  for (const d of doors) {
    const E = d.E;
    let half = d.half, top = d.top;
    if (!E || !(half > 0.01) || !(top > 0.01)) continue;
    // ⚠ ONLY A DOOR YOU CAN SEE, AND ONLY CLOSE TO (DOOR_FAR). Each glass pair is a few dozen quads clipped and
    // projected by hand, about half a millisecond, and freelook-view.js doorLeaves hands over every door within 8
    // tiles: from the Solenne's 24th floor that was 17 doors and 8.4 ms a frame, most of them behind the eye or
    // 100 m down the street (2026-12-07). Past DOOR_FAR the model's own doorway is what you see, as it is for any door
    // without a Stage; a door behind the eye is dropped outright.
    // ⚠ MEASURED AT THE DOORWAY, NOT THE TILE'S MIDDLE. From the street the tile's middle is past the door, so either
    // will do; from inside, facing out, it's behind you, and every street door was dropped as behind the eye: the
    // lobby's doorway showed the street with no leaves in it (the Clone Facility's, 2026-12-08).
    if (eye) {
      const cx = d.cx || 0, mx = d.x - ox + cx * E[1] + d.plane * E[0], my = d.y - oy - cx * E[0] + d.plane * E[1];
      const mz = ((d.sill || 0) + top) / 2, ddx = mx - eye[0], ddy = my - eye[1], ddz = mz - eye[2];
      if (ddx * ddx + ddy * ddy + ddz * ddz > DOOR_FAR * DOOR_FAR) continue;
      if (cam.rawF && cam.rawF(mx, my, mz) < -2 * half) continue;
    }
    // the model's own door and its animation stand (flags.room.street_door.own: the clone arm's); a door sent for the
    // prompt's ring alone (`ring`) is the model's too, and gets only the ring (promptRing, below)
    const ringOnly = !!d.ring || !!d.look?.own;
    if (ringOnly && !d.hl) continue;
    const kind = kindOf(d), K = DOOR_KINDS[kind], L = d.look || null;
    const cx = d.cx || 0;
    // the model's own frame: y out of the front, x along it (windshield.js facePt), about the doorway's middle
    const at = (lx, ly, z) => [d.x - ox + (lx + cx) * E[1] + ly * E[0], d.y - oy - (lx + cx) * E[0] + ly * E[1], z];
    // a point moved onto the leaves' plane along the line from the eye (see the ⚠ above), `layer` steps nearer
    const n = [E[0], E[1]], p0 = at(0, d.plane, 0), c0 = n[0] * p0[0] + n[1] * p0[1];
    const inside = !!eye && n[0] * eye[0] + n[1] * eye[1] < c0;
    // ⚠ FROM INSIDE, THE LOBBY'S OWN DOORWAY FRAMES IT. The door is fitted to the model's doorway, which needn't be the
    // room's: the Clone Facility's is 1.87 m wide on a plinth 0.57 m up, its lobby's 1.4 m wide at street level. So
    // from inside the leaves aren't pulled toward the eye (a pull of 0.05 tiles stood them a metre in front of the
    // lobby's wall, over it), and they run down to the street: the lobby's wall and floor hide whatever of them is
    // past its own opening, and none of the opening is left empty under them. They also stand IN_BACK out into the
    // wall's depth: on the plane, the nearer leaf's box stood 3 cm proud of the wall's face, and its top showed over
    // the lobby's door head.
    // ⚠ AND FROM INSIDE THEY'RE THE SIZE OF THE LOBBY'S DOORWAY (`w` metres, `leafZ` tiles up), a hand's breadth behind its
    // frame all round. Cut to it but still as tall as the model's door, a shop's 2.5 m leaves had no top rail in a 2 m
    // doorway: the glass and the lock's light ran straight up into the head (David, 2026-12-30).
    if (inside && d.w > 0 && Number.isFinite(d.leafZ) && d.leafZ > 0.05) { half = d.w / 2 / TILE_M + IN_LAP; top = d.leafZ + IN_LAP; }
    const sill = inside ? Math.min(0, d.sill || 0) : d.sill || 0, H = top - sill, pull = inside ? 0 : LEAF_PULL;
    const dl = inside ? { ...d, plane: d.plane + IN_BACK } : d, P = (lx, z) => at(lx, dl.plane, z);
    // ⚠ AND CUT TO WHAT SHOWS THROUGH THAT OPENING. The leaves run on behind the lobby's wall where the model's doorway is
    // the wider, and the wall hid all of them but the thin tops of the hazard band, the kick plate and the threshold: the
    // decal pass's slope-scaled bias (gl/decals.js) grows as a face turns edge-on, and brought those out through the wall
    // as lines a third of a metre long either side of Voltage's door (2026-12-25). Cut on the line of sight past each
    // jamb of the room's own opening (`w`, metres), so nothing you could have seen goes.
    // ⚠ AND PAST ITS HEAD (`headZ`, tiles up). A ballpark gate's leaves are 7 m high and Precinct 9's nearly 5, the room's
    // doorway 2.05, and the leaves' bars and edges came out through the plaster over the door the same way (2026-12-26).
    const seen = inside && d.w > 0 && Number.isFinite(d.back) ? sightSides(eye, at(-d.w / 2 / TILE_M, d.back, 0), at(d.w / 2 / TILE_M, d.back, 0), n) : null;
    if (seen && Number.isFinite(d.headZ) && d.headZ < top) seen.push(sightHead(eye, at(0, d.back, d.headZ), n));
    const onPlane = (p, layer) => {
      if (!eye) return p;
      const dx = p[0] - eye[0], dy = p[1] - eye[1], dz = p[2] - eye[2], den = n[0] * dx + n[1] * dy;
      if (Math.abs(den) < 1e-6) return null;
      const t = (c0 - n[0] * eye[0] - n[1] * eye[1]) / den, len = Math.hypot(dx, dy, dz) * t;
      // a corner a grazing line of sight would throw far along the plane is left where it is
      if (!(t > 0.33 && t < 3) || !(len > 1e-4)) return null;
      const k = t * Math.max(0.5, 1 - (layer * LAYER) / len);
      return [eye[0] + dx * k, eye[1] + dy * k, eye[2] + dz * k];
    };
    // one quad of the door: corners in the doorway's frame, drawn on the leaves' plane
    // ⚠ WHOLE QUADS, AND NEVER FROM INSIDE. The move onto the plane is for the backing (point 3 above), drawn only
    // from outside. From inside, an open leaf stands between the eye and the plane, so moving it there put it behind
    // the lobby's own glass and wall; near edge-on the line of sight barely meets the plane, and some corners were
    // thrown far off while others stayed put. Either way parts of the leaf vanished as you came round it. So a quad
    // moves only if every corner moves sanely; otherwise it's drawn where it really is.
    // ⚠ CLIPPED AT THE EYE, NEVER DROPPED. emitDecoFill sends a quad only if every corner is in front of the walker's
    // near distance, so a leaf you walked up to, or past, went whole the moment one corner came by your shoulder. Each
    // quad is cut where it crosses NEAR_CUT first and the part in front is sent (clipNear).
    const Q = (pts, fill, alpha = 1, layer = 1, ramp = null, skin = null) => {
      let out = pts;
      if (!inside) { const moved = pts.map((p) => onPlane(p, layer)); if (moved.every((m) => m !== null)) out = moved; }
      out = clipNear(cam, out);
      if (out && seen) for (const side of seen) if (!(out = clipSide(out, eye, side))) break;
      if (out) emitDecoFill(ctx, cam, out, fill, alpha, pull, 'streetdoor', true, ramp, skin);
    };
    const open = Math.max(0, Math.min(1, d.open || 0)), z0 = sill + H * SILL, z1 = sill + H * HEAD;
    if (ringOnly) { promptRing(d, at, dl.plane, half, sill, top, Q, eye, now); continue; }

    // ── 2. WHAT FILLS THE OPENING ─────────────────────────────────────────────────────────────
    // The room through the doorway where the GPU draws it; else the lobby as last seen from here (lobby-still.js),
    // the dark for a dark door (flags.room.street_door.dark: the Cherry Pit's, the Embassy's), or a lobby's dim.
    // ⚠ ALWAYS ONE OR THE OTHER: with neither, the model's own still door is what you see through the glass.
    const portal = !!(portals && portals.has(d.x + ',' + d.y));
    // ⚠ NOT FROM INSIDE. The backing stands for the lobby seen from the street; with the eye behind the leaves'
    // plane (walking the lobby in one-world) it is a slab of colour across the street through the glass.
    if (!portal && !inside && !L?.through) {
      const back = d.back ?? d.plane - 0.006, B = (lx, z) => at(lx, back, z);
      const quad = [B(-half, top), B(half, top), B(half, sill), B(-half, sill)];
      // ⚠ NEVER A BLACK BLOCK. A dark door backed its opening in near-black and an unlit lobby in charcoal, which
      // read as a slab of colour between the leaves. Behind every door now is the lobby's dim, by day or night.
      if (d.card) emitDecoFill(ctx, cam, quad, night ? 'rgb(70,64,52)' : 'rgb(96,88,74)', 1, BACK_PULL, 'lobbycard', true, null, d.card);
      else emitDecoFill(ctx, cam, quad, night ? 'rgb(112,94,68)' : 'rgb(92,86,76)', 1, BACK_PULL, 'streetdoor', true, night ? ['rgb(150,128,92)', 'rgb(84,70,50)'] : ['rgb(124,116,102)', 'rgb(70,66,58)']);
    }
    // a runner out of the door across the pavement (flags.room.street_door.runner, a colour), from the doorway's foot
    // to a couple of metres out, with a gilt edge either side. Flat on the ground, so not projected.
    if (L?.runner) {
      const out = L.runner_m ? L.runner_m / TILE_M : RUNNER_OUT, w = half * 0.72, y0 = d.plane - 0.004, y1 = d.plane + out;
      const R = (x0, x1, a, b, k, fill, ramp = null) => {
        const G = (lx, ly) => at(lx, ly, RUNNER_Z + k * RUNNER_STEP);
        emitDecoFill(ctx, cam, [G(x0, b), G(x1, b), G(x1, a), G(x0, a)], fill, 1, RUNNER_PULL, 'streetdoor', true, ramp);
      };
      const lit = night ? 0.72 : 1, cloth = shade(L.runner, lit), pile = [shade(L.runner, lit * 1.12), shade(L.runner, lit * 0.86)];
      const bind = shade(L.runner, lit * 0.45), gilt = night ? 'rgb(168,132,66)' : 'rgb(206,166,86)', brass = night ? 'rgb(196,160,92)' : 'rgb(222,190,118)';
      R(-w, w, y0, y1, 0, cloth, pile);                                                   // the wool, lighter by the door
      for (const s of [-1, 1]) {
        R(s * w, s * w * 0.95, y0, y1, 1, bind);                                         // the dark binding down each edge
        R(s * w * 0.86, s * w * 0.9, y0, y1, 2, gilt);                                   // a gold band just in from it
        R(s * w * 0.8, s * w * 0.815, y0, y1, 2, gilt);                                  // and a thin one inside that
      }
      R(-w, w, y1 - 0.006, y1, 1, bind);                                                 // the bound end at the kerb
      R(-w * 0.9, w * 0.9, y1 - 0.0045, y1 - 0.0025, 2, brass);                          // a brass rod holding it down
    }
    if (d.glass === false && K.glass) continue;

    // ── 3. THE LEAVES, BY KIND ────────────────────────────────────────────────────────────────
    // the glass's tint (flags.room.street_door.glass), darker with the dark behind it; the metal round each leaf
    const dark = false, dim = 1, tint = L?.glass ? shade(L.glass, (night ? 1.25 : 1) * dim) : (dark ? shade('#5a6e74', dim) : null);
    // the pane is clear: a tint keeps its brightness and loses its hue, so no door reads as painted blue
    // at night it takes the lobby's lamplight, the amber of the lit windows round it
    const pane = (tint ? [grey(tint, 1.35), grey(tint, 1)] : glass).map((c) => (night ? warm(c) : c)), trim = L?.trim ? shade(L.trim, night ? 0.85 : 1) : rail, shadeTrim = trim;
    // one-way glass (flags.room.street_door.oneway): a mirror from the street, so the room doesn't show through
    const see = L?.oneway ? 0.92 : portal ? (night ? 0.24 : 0.34) : (d.card ? 0.28 : 0.6);
    // a door the model drew no doorway for (fit 'room': the room's own width on a plain wall or a curtain of glass)
    // gets a frame of its own, jambs and a head, so it's set in the wall and doesn't float on it
    // (as boxes with a depth, a jamb you can see the side of as you come along the wall, not a painted strip)
    // the door's own style, by where the building stands (client/shared/door-styles.js); a crest is a door of its own
    const style = isDoorStyle(L?.style) && L.style !== 'steel' && !L.crest && (kind === 'hololock' || kind === 'glasslock') ? L.style : null;
    if (d.fit === 'room') {
      const trim = L?.trim || !style ? shadeTrim : shade(doorFrameOf(style).jamb, night ? 0.72 : 1);
      const fw = Math.max(half * 0.09, 0.003), M = 1 / TILE_M, dep = 0.07 * M, mid = dl.plane - 0.02 * M;
      const piece = (x0, x1) => boxer((f, z, o) => at(x0 + (x1 - x0) * f, mid + (o || 0), z), seesFrom(eye), Q);
      piece(-half - fw, -half)(0, 1, sill, top + fw, trim, 3, dep);
      piece(half, half + fw)(0, 1, sill, top + fw, trim, 3, dep);
      piece(-half - fw, half + fw)(0, 1, top, top + fw, trim, 3, dep);
    }
    threshold(at, dl, half, sill, shade(trim, 1.15), Q, eye);
    const D = { d: dl, Q, P, at, half, top, sill, z0, z1, open, pane, trim, L, night, see, now, eye, sees: seesFrom(eye), opaque: !K.glass, locked: !!d.locked, inside };
    if (K.move === 'revolve') revolving(D);
    else if (kind === 'vault') vaultPair(D);
    else if (style) {
      const zf = L?.fanlight ? sill + (top - sill) * FAN_AT : top;
      if (L?.fanlight) fanlight({ P, Q, half, top, sill, z1: zf, metal: trim, pane, see });
      styledLeaves({ ...D, top: zf }, style);
    }
    else if (kind === 'hololock') hololockPair(D);
    else if (kind === 'glasslock' && L?.fanlight) {
      // a fanlight over a glass hololock (the Embassy's): the leaves stop at the transom and the bars fill the head
      const zf = sill + (top - sill) * FAN_AT;
      fanlight({ P, Q, half, top, sill, z1: zf, metal: trim, pane, see });
      glassLockPair({ ...D, z1: zf });
    } else if (kind === 'glasslock') glassLockPair(D);
    else if (K.move === 'slide') slidingPair(D);
    else if (K.glass) hingedGlass(D, K.leaves);
    else foldingGate(D);
    if (d.hl) promptRing(d, at, dl.plane, half, sill, top, Q, eye, now);
  }
}

// Two leaves that slide into the wall either side: each one's inner edge moves out and its outer edge stays, so open
// it's a sliver against the jamb.
// Each leaf is boxes in its own frame (boxer): the glass in a metal frame of a known depth, so it holds up edge-on, and
// the glass itself with a sheen (glassPane). The leaves slide on a track: the far one a hair behind the near one.
function slidingPair({ d, Q, P, at, sees, half, top, z0, z1, open, pane, trim, L, see, night, opaque }) {
  const T = LEAF_TH / TILE_M, h = z1 - z0;
  const frame = (s, a, b) => { const pt = (f, z, o) => at(b + (a - b) * f, d.plane + s * T * 0.6 + (o || 0), z); return { pt, box: boxer(pt, sees, Q) }; };
  // a mechanical pair (kind 'mech'): brushed steel, opaque, two seams across and a bright stile at the meeting edge
  if (opaque) {
    const steel = shade(L?.leaf || '#8a9096', night ? 0.7 : 1), seam = shade(steel, 0.55), lit = shade(steel, 1.35);
    for (const s of [-1, 1]) {
      const inner = GAP + (half - GAP) * open * 0.92, outer = half;
      if (outer - inner < 0.002) continue;
      const a = s * inner, b = s * outer, w = STILE, { pt, box } = frame(s, a, b);
      box(0, 1, z0, z1, steel, 0, T * 1.2);
      Q([pt(0, z1, 0), pt(1, z1, 0), pt(1, z0, 0), pt(0, z0, 0)], steel, 1, 0.6, [lit, steel]);   // the face's brushed ramp
      box(1 - w, 1, z0, z1, lit, 1, T * 1.35);
      box(0, 1 - w, z0 + h * 0.1, z0 + h * 0.12, seam, 1, T * 1.25);
      box(0, 1 - w, z0 + h * 0.88, z0 + h * 0.9, seam, 1, T * 1.25);
    }
    return;
  }
  for (const s of [-1, 1]) {
    const inner = GAP + (half - GAP) * open * 0.92, outer = half;
    if (outer - inner < 0.002) continue;
    const a = s * inner, b = s * outer, { pt, box } = frame(s, a, b), wf = Math.min(0.12, (half * 0.06) / (outer - inner));
    glassPane(pt, sees, Q, 0, 1, z0, z1, pane, Math.max(see, 0.5), night);
    // the frame: a stile at each edge, the meeting one heavier, and rails at the head and the foot
    const t = h * 0.035;
    box(1 - wf * 1.4, 1, z0, z1, trim, 1, T);
    box(0, wf, z0, z1, trim, 1, T);
    box(wf, 1 - wf * 1.4, z1 - t, z1, trim, 1, T);
    box(wf, 1 - wf * 1.4, z0, z0 + t * (L ? 2.5 : 1.2), trim, 1, T);
    if (!L) continue;
    const w = (outer - inner) * STILE, tw = half * 0.05;
    // the S pull (flags.room.street_door.handle 's'): a tall cast handle by the meeting stile, the two leaves'
    // mirrored so the pair meets as a figure. It rides with the leaf.
    const zs = z0 + (top - z0) * 0.5;
    if (L.handle === 's') {
      const hw = half * 0.13, x0 = a + s * (w + half * 0.02), x1 = x0 + s * hw, hh = (top - z0) * 0.42;
      if (Math.abs(x1) <= outer) { const [l, r] = s < 0 ? [x1, x0] : [x0, x1]; Q([P(l, zs + hh / 2), P(r, zs + hh / 2), P(r, zs - hh / 2), P(l, zs - hh / 2)], trim, 1, 2, null, sHandleSkin(trim, pane[1], s < 0)); }
    } else if (L.monogram) {
      const hw = half * 0.16, x0 = a + s * (w + half * 0.03), x1 = x0 + s * hw, zm = z0 + (top - z0) * 0.47, hh = (top - z0) * 0.17;
      if (Math.abs(x1) <= outer) { const [l, r] = s < 0 ? [x1, x0] : [x0, x1]; Q([P(l, zm + hh / 2), P(r, zm + hh / 2), P(r, zm - hh / 2), P(l, zm - hh / 2)], trim, 1, 2, null, monogramSkin(L.monogram, trim)); }
    }
  }
}

// a fanlight over a pair's head: a transom rail, the frame, and glazing bars fanned from the middle of the rail.
// The hinged hotel pair's, and the Embassy's sliding bronze pair (glasslock crest 'embassy') under the same
function fanlight({ P, Q, half, top, sill, z1, metal, pane, see }) {
  const zt = z1 + (top - sill) * 0.025, bar = (top - sill) * 0.022;
  Q([P(-half, zt), P(half, zt), P(half, z1), P(-half, z1)], metal, 1, 1);
  Q([P(-half, top), P(half, top), P(half, zt), P(-half, zt)], pane[1], see, 0, pane);
  Q([P(-half, top), P(half, top), P(half, top - bar), P(-half, top - bar)], metal, 1, 1);
  for (let i = 0; i < 7; i++) {
    // a bar from the rail's middle out to the head and the jambs, thin at the hub and wider where it lands
    const a = Math.PI * (i + 1) / 8, ex = -Math.cos(a), ez = Math.sin(a), span = top - zt;
    const rx = Math.min(half / Math.max(Math.abs(ex), 1e-3), span / Math.max(ez, 1e-3));
    const x1 = ex * rx, zz = zt + ez * rx, w0 = half * 0.008, w1 = half * 0.022, nx = ez, nz = -ex;
    Q([P(-nx * w0, zt - nz * w0), P(nx * w0, zt + nz * w0), P(x1 + nx * w1, zz + nz * w1), P(x1 - nx * w1, zz - nz * w1)], metal, 1, 1);
  }
}

// Glazed leaves hinged at the jambs, each a metal-framed pane with a middle rail and a kick plate, turned in by up to
// 80 degrees: a pair meeting in the middle (`swing`) or one leaf across the whole opening (`single`).
function hingedGlass({ d, Q, P, at, half, top, z0, z1: zHead, open, pane, trim, L, see: see0, eye, night }, leaves) {
  // black glass (a tint near black: the Solenne's) reads as black, not as a faint veil over the room
  const lum = L?.glass ? (shade(L.glass, 1).match(/\d+/g) || [255, 255, 255]).map(Number).reduce((a, b) => a + b, 0) / 3 : 255;
  const see = lum < 24 ? Math.max(see0, 0.78) : see0;
  const t = open * 1.4, metal = L?.trim ? trim : 'rgb(138,106,68)';
  const z1 = L?.fanlight ? d.sill + (top - d.sill) * FAN_AT : zHead;
  // the fanlight over the leaves: a transom rail, the frame, and glazing bars fanned from the middle of the rail
  if (L?.fanlight) fanlight({ P, Q, half, top, sill: d.sill, z1, metal, pane, see });
  const sides = leaves === 1 ? [-1] : [-1, 1];
  for (const s of sides) {
    const hx = s * half, len = leaves === 1 ? 2 * half - GAP : half - GAP;
    // a point `f` of the way from hinge to free edge, at height z: turned in about the hinge, behind the plane
    // `o` is tiles off the leaf's middle along its normal, for the frame's depth. The leaf is shortened by its own
    // half-thickness at the hinge, so a box turned in about the jamb stays inside the opening.
    const T = LEAF_TH / TILE_M, nx = Math.sin(t), ny = -s * Math.cos(t), L0 = T * 1.2, ln = len - L0;
    const pt = (f, z, o = 0) => at(hx - s * (L0 + ln * f) * Math.cos(t) + nx * o, d.plane - (L0 + ln * f) * Math.sin(t) + ny * o, z);
    const quad = (f0, f1, za, zb, col, layer, ramp, a = 1, skin = null, o = 0) => Q([pt(f0, zb, o), pt(f1, zb, o), pt(f1, za, o), pt(f0, za, o)], col, a, layer, ramp, skin);
    const h = z1 - z0, stile = leaves === 1 ? 0.06 : 0.12, zm = (z0 + z1) / 2;
    // which face of the leaf the eye sees: the frame's front is drawn on that side, its edges only where they face it
    const sees = (from, to) => !eye || ((to[0] - from[0]) * (eye[0] - to[0]) + (to[1] - from[1]) * (eye[1] - to[1]) + (to[2] - from[2]) * (eye[2] - to[2])) > 0;
    const sg = sees(pt(0.5, zm, 0), pt(0.5, zm, T)) ? 1 : -1;
    // ⚠ 3-D METAL, STILL DECALS: a bar is a box th tiles either side of the glass. Its edges are drawn first, shaded,
    // then its face, so the frame stands proud of the glass and the glass sits back in it.
    const bar = (f0, f1, za, zb, col, layer, th = T, skin = null) => {
      const fm = (f0 + f1) / 2, zc = (za + zb) / 2, side = shade(col, 0.55), top = shade(col, 1.3), foot = shade(col, 0.4);
      const edge = (pts, c) => Q(pts, c, 1, layer);
      if (sees(pt(fm, zc), pt(f0, zc))) edge([pt(f0, zb, -th), pt(f0, zb, th), pt(f0, za, th), pt(f0, za, -th)], side);
      if (sees(pt(fm, zc), pt(f1, zc))) edge([pt(f1, zb, -th), pt(f1, zb, th), pt(f1, za, th), pt(f1, za, -th)], side);
      if (sees(pt(fm, zc), pt(fm, zb))) edge([pt(f0, zb, -th), pt(f1, zb, -th), pt(f1, zb, th), pt(f0, zb, th)], top);
      if (sees(pt(fm, zc), pt(fm, za))) edge([pt(f0, za, -th), pt(f1, za, -th), pt(f1, za, th), pt(f0, za, th)], foot);
      quad(f0, f1, za, zb, col, layer + 0.5, null, 1, skin, sg * th);
    };
    // ⚠ SEE-THROUGH GLASS: the room (or the dark) shows through it, a little darkened
    glassPane(pt, sees, Q, 0, 1, z0, z1, pane, see, night);
    bar(0, stile, z0, z1, metal, 1); bar(1 - stile, 1, z0, z1, metal, 1);
    bar(stile, 1 - stile, z1 - h * 0.05, z1, metal, 1); bar(stile, 1 - stile, z0, z0 + h * 0.16, metal, 1);
    if (L?.handle !== 's') bar(stile, 1 - stile, z0 + h * 0.46, z0 + h * 0.49, metal, 1);
    if (L?.handle === 's') {
      // ORNATE: a lit bead inset round the glass, a raised kick plate with the monogram in a medallion, and the tall
      // cast S pull by the free edge on two posts, the pair's mirrored so the two meet as a figure (sHandleSkin)
      const bead = shade(metal, 1.4), deep = shade(metal, 0.62), e = 0.014, bt = T * 0.45;
      bar(stile, stile + e, z0 + h * 0.16, z1 - h * 0.05, bead, 2, bt); bar(1 - stile - e, 1 - stile, z0 + h * 0.16, z1 - h * 0.05, bead, 2, bt);
      bar(stile + e, 1 - stile - e, z1 - h * 0.06, z1 - h * 0.05, bead, 2, bt);
      bar(stile + e, 1 - stile - e, z0 + h * 0.16, z0 + h * 0.17, bead, 2, bt);
      bar(0.12, 0.88, z0 + h * 0.03, z0 + h * 0.13, deep, 3, T * 1.25);
      if (L.monogram) quad(s > 0 ? 0.58 : 0.42, s > 0 ? 0.42 : 0.58, z0 + h * 0.04, z0 + h * 0.12, metal, 4, null, 1, monogramSkin(L.monogram, metal), sg * T * 1.3);
      const f0 = leaves === 1 ? 0.8 : 0.7, f1 = leaves === 1 ? 0.9 : 0.86;
      sPull({ pt, sees, Q, metal, fp: (f0 + f1) / 2, W: (f1 - f0) * ln, mz: z0 + h * 0.56, mh: h * 0.42, flip: s > 0, sg, T, ln });
      continue;
    }
    // the pull: a plate by the free edge, with the monogram if the building has one
    const mz = z0 + h * 0.5, mh = h * 0.16, f0 = leaves === 1 ? 0.84 : 0.72, f1 = leaves === 1 ? 0.92 : 0.86;
    // ⚠ a right leaf runs from its hinge leftward, so its plate's corners go the other way or the letter reads backwards
    bar(s > 0 ? f1 : f0, s > 0 ? f0 : f1, mz - mh / 2, mz + mh / 2, metal, 2, T * 1.4, L?.monogram ? monogramSkin(L.monogram, metal) : null);
  }
}

// THE S PULL IN THE ROUND: a cast bar swept along an S, out in front of the leaf on two round posts that stand on
// rosettes on the glass, with a ball at each end. Every facet is a quad of its own shaded by its own normal against a
// light above and in front, so it reads as solid metal from any side; facets turned from the eye aren't drawn.
// `pt(f, z, o)` is the leaf's frame (across the leaf, height, out of its plane), all in tiles; `W` and `mh` are the
// pull's width and height, `flip` mirrors it so a pair meets as a figure.
const PULL_N = 20, PULL_SIDES = 10;
function sPull({ pt, sees, Q, metal, fp, W, mz, mh, flip, sg, T, ln }) {
  const M = 1 / TILE_M, r = 0.0125 * M, front = sg * (T + 0.055 * M), mir = flip ? -1 : 1;
  // the bar's line, as the old card drew it (a 64 by 256 card), in tiles about the pull's middle
  const card = (px, py) => [mir * (px - 32) / 64 * W, (128 - py) / 256 * mh];
  const arcs = [[[44, 26], [8, 10], [6, 112], [32, 128]], [[32, 128], [58, 144], [56, 246], [20, 230]]];
  const line = [];
  for (const [p0, p1, p2, p3] of arcs) {
    for (let i = line.length ? 1 : 0; i <= PULL_N; i++) {
      const u = i / PULL_N, a = (1 - u) ** 3, b = 3 * (1 - u) ** 2 * u, c = 3 * (1 - u) * u * u, d = u ** 3;
      line.push(card(a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]));
    }
  }
  // a point `x` tiles across and `y` up off the middle, `o` tiles out of the leaf
  const at = (x, y, o) => pt(fp + x / ln, mz + y, o);
  // brightness of a facet whose normal is (nx across, ny up, nf out toward the front)
  const lit = (nx, ny, nf) => {
    const l = Math.max(0, nx * 0.28 * mir + ny * 0.5 + nf * 0.82), spec = l ** 14;
    return 0.38 + 0.62 * l + 0.6 * spec;
  };
  const face = (pts, mid, out, k) => { if (sees(mid, out)) Q(pts, shade(metal, k), 1, 5); };
  // the bar: a ring of PULL_SIDES round each point of the line, joined ring to ring
  const rings = line.map((p, i) => {
    const q0 = line[Math.max(0, i - 1)], q1 = line[Math.min(line.length - 1, i + 1)];
    let tx = q1[0] - q0[0], ty = q1[1] - q0[1];
    const tl = Math.hypot(tx, ty) || 1; tx /= tl; ty /= tl;
    const nx = -ty, ny = tx;
    return Array.from({ length: PULL_SIDES }, (_, j) => {
      const g = j / PULL_SIDES * Math.PI * 2, c = Math.cos(g), s = Math.sin(g);
      return { p: at(p[0] + nx * c * r, p[1] + ny * c * r, front + sg * s * r), n: [nx * c, ny * c, s] };
    });
  });
  for (let i = 0; i + 1 < rings.length; i++) {
    const A = rings[i], B = rings[i + 1], axis = at((line[i][0] + line[i + 1][0]) / 2, (line[i][1] + line[i + 1][1]) / 2, front);
    for (let j = 0; j < PULL_SIDES; j++) {
      const jn = (j + 1) % PULL_SIDES, n = [0, 1, 2].map((k) => (A[j].n[k] + A[jn].n[k]) / 2);
      const out = [0, 1, 2].map((k) => (A[j].p[k] + A[jn].p[k] + B[j].p[k] + B[jn].p[k]) / 4);
      face([A[j].p, A[jn].p, B[jn].p, B[j].p], axis, out, lit(...n));
    }
  }
  // a ball on each end of the bar
  const ball = (x, y, o, rb) => {
    const c = at(x, y, o), LAT = 5, LON = 10;
    const P = (la, lo) => { const ph = -Math.PI / 2 + la / LAT * Math.PI, lm = lo / LON * Math.PI * 2, cp = Math.cos(ph); return { p: at(x + rb * cp * Math.cos(lm), y + rb * cp * Math.sin(lm), o + sg * rb * Math.sin(ph)), n: [cp * Math.cos(lm), cp * Math.sin(lm), Math.sin(ph)] }; };
    for (let la = 0; la < LAT; la++) for (let lo = 0; lo < LON; lo++) {
      const a = P(la, lo), b = P(la, lo + 1), cc = P(la + 1, lo + 1), dd = P(la + 1, lo);
      const n = [0, 1, 2].map((k) => (a.n[k] + cc.n[k]) / 2), out = [0, 1, 2].map((k) => (a.p[k] + cc.p[k]) / 2);
      face([a.p, b.p, cc.p, dd.p], c, out, lit(...n));
    }
  };
  ball(line[0][0], line[0][1], front, r * 1.7);
  ball(line[line.length - 1][0], line[line.length - 1][1], front, r * 1.7);
  // a round post out of the glass, from depth o0 to o1, at (x, y)
  const post = (x, y, o0, o1, rp, kk = 1) => {
    const ring = (o) => Array.from({ length: PULL_SIDES }, (_, j) => { const g = j / PULL_SIDES * Math.PI * 2; return { p: at(x + Math.cos(g) * rp, y + Math.sin(g) * rp, o), n: [Math.cos(g), Math.sin(g), 0] }; });
    const A = ring(o0), B = ring(o1), axis = at(x, y, (o0 + o1) / 2);
    for (let j = 0; j < PULL_SIDES; j++) {
      const jn = (j + 1) % PULL_SIDES, n = [0, 1, 2].map((k) => (A[j].n[k] + A[jn].n[k]) / 2);
      face([A[j].p, A[jn].p, B[jn].p, B[j].p], axis, [0, 1, 2].map((k) => (A[j].p[k] + B[jn].p[k]) / 2), lit(...n) * kk);
    }
    // the cap facing out
    const cap = at(x, y, o1);
    if (sees(at(x, y, (o0 + o1) / 2), cap)) Q(B.map((q) => q.p), shade(metal, lit(0, 0, 1) * kk), 1, 5);
  };
  // the posts: where the line passes a quarter of the way in from each end, a stepped rosette on the glass under each
  for (const i of [Math.round(line.length * 0.16), Math.round(line.length * 0.84)]) {
    const [x, y] = line[i], g = sg * T;
    post(x, y, g, g + sg * 0.006 * M, r * 2.8, 0.85);
    post(x, y, g + sg * 0.006 * M, g + sg * 0.012 * M, r * 1.9, 1);
    post(x, y, g + sg * 0.012 * M, front, r * 0.75, 0.9);
  }
}

// A steel folding gate (`grille`, a works'). The room (or the dark) shows between its bars.
function foldingGate({ d, Q, at, sees, half, top, sill, open, night }) {
  const z0 = sill, z1 = sill + (top - sill) * HEAD, h = z1 - z0, hx = half, len = 2 * half - GAP;
  const steel = night ? 'rgb(70,70,74)' : 'rgb(96,96,100)';
  // THE GRILLE IS A FOLDING GATE: a scissor gate that runs in a channel at the head and the sill and concertinas
  // against the hinge jamb as F opens it. It never leaves the doorway's plane, so nothing of it swings through the
  // wall the way a hinged cage did (seen from the street, a cage swung in stuck out sideways through the brick).
  const flatPt = (f, z, o = 0) => at(hx - len * f, d.plane - o, z), gbox = boxer(flatPt, sees, Q);
  const GT = 0.016 / TILE_M, N = 7, packed = 0.13, run = 1 - (1 - packed) * open;   // how far across the gate reaches
  const iron = shade(steel, 0.9), lattice = shade(steel, 0.78), brass = night ? 'rgb(150,124,70)' : 'rgb(184,152,88)';
  // the channels: fixed, the full width, set into the reveal at head and sill, with a lip each side
  gbox(0, 1, z1 - h * 0.035, z1, shade(steel, 0.7), 0, GT * 1.6);
  gbox(0, 1, z0, z0 + h * 0.02, shade(steel, 0.7), 0, GT * 1.6);
  // the pickets: a stile at each end and pickets between, sliding in the channels
  const fs = []; for (let i = 0; i <= N; i++) fs.push(run * i / N);
  for (let i = 0; i < N; i++) {
    // the lattice: an X of flat strap between each pair of pickets, in two tiers, pivoting at its middle
    const a = fs[i], b2 = fs[i + 1], w = 0.009;
    for (const [za, zb] of [[z0 + h * 0.03, z0 + h * 0.5], [z0 + h * 0.5, z1 - h * 0.04]]) {
      for (const [p0, p1] of [[a, b2], [b2, a]]) {
        Q([flatPt(p0 - w, zb, GT * 0.4), flatPt(p0 + w, zb, GT * 0.4), flatPt(p1 + w, za, GT * 0.4), flatPt(p1 - w, za, GT * 0.4)], lattice, 1, 1, [shade(lattice, 1.2), shade(lattice, 0.75)]);
      }
      // the rivet the straps pivot on
      const m = (a + b2) / 2, zm = (za + zb) / 2;
      gbox(m - 0.012, m + 0.012, zm - h * 0.008, zm + h * 0.008, brass, 2, GT * 0.7);
    }
  }
  fs.forEach((f, i) => { const end = i === 0 || i === N, ww = end ? 0.03 : 0.012; gbox(f - (i === 0 ? 0 : ww), f + (i === N ? ww * 1.3 : ww), z0 + h * 0.02, z1 - h * 0.035, end ? iron : steel, 1.5, GT * (end ? 1 : 0.75)); });
  // the lock box and its handle on the leading stile
  const le = fs[N];
  gbox(le - 0.01, le + 0.06, z0 + h * 0.44, z0 + h * 0.56, shade(steel, 0.6), 2.5, GT * 1.5);
  gbox(le + 0.015, le + 0.04, z0 + h * 0.47, z0 + h * 0.53, brass, 3, GT * 2.2);
}

// A REVOLVING DOOR: four glass wings on a post, turning in a drum of curved glass under a round canopy. It turns
// while somebody is at it (`open`), and stops where it is. The drum is centred a little behind the doorway's plane,
// as wide as the opening; its two curved walls close the sides and the front and back are open.
// Each part is drawn in the order of its own distance from the eye, far first, so a wing passes behind the post.
const spins = new Map();
function revolving({ d, Q, at, half, top, z0, z1, open, pane, trim, now, eye }) {
  const key = d.x + ',' + d.y, was = spins.get(key) || { a: 0.3, t: now };
  const dt = Math.min(0.1, Math.max(0, (now - was.t) / 1000));
  const s = { a: was.a + dt * REV_SPEED * open, t: now };
  spins.set(key, s);
  if (spins.size > 32) spins.delete(spins.keys().next().value);
  const R = half, cy = d.plane - R * 0.55, C = (a, r, z) => at(Math.cos(a) * r, cy + Math.sin(a) * r, z);
  // ⚠ THE GLASS IS FAINT AND THE METAL IS HEAVY. Every pane is seen through two or three others, so glass as dense as
  // a sliding door's washed the whole drum to one pale sheet; the frames are what say it's a revolving door.
  const zw = z0 + (top - z0) * 0.86, h = zw - z0, parts = [];
  const push = (pts, col, alpha, ramp) => parts.push({ pts, col, alpha, ramp, m: pts.reduce((q, p) => [q[0] + p[0] / pts.length, q[1] + p[1] / pts.length], [0, 0]) });
  // the drum's walls: an arc either side, 50 degrees each way of the jambs' line, in four panes with a mullion each
  for (const mid of [0, Math.PI]) {
    for (let i = 0; i < 4; i++) {
      const a0 = mid - 0.87 + i * 0.435, a1 = a0 + 0.435;
      push([C(a0, R, zw), C(a1, R, zw), C(a1, R, z0), C(a0, R, z0)], pane[1], 0.2, pane);
      push([C(a0, R, zw), C(a0 + 0.07, R, zw), C(a0 + 0.07, R, z0), C(a0, R, z0)], trim, 1);
    }
    push([C(mid + 0.87 - 0.07, R, zw), C(mid + 0.87, R, zw), C(mid + 0.87, R, z0), C(mid + 0.87 - 0.07, R, z0)], trim, 1);
  }
  // the wings, each a glass pane in a frame with a push bar, and the post they turn on
  for (let k = 0; k < 4; k++) {
    const a = s.a + k * Math.PI / 2, r = R * 0.97, w = R * 0.06, bar = h * 0.05;
    push([C(a, 0, zw), C(a, r, zw), C(a, r, z0), C(a, 0, z0)], pane[1], 0.28, pane);
    push([C(a, r - w, zw), C(a, r, zw), C(a, r, z0), C(a, r - w, z0)], trim, 1);
    push([C(a, 0, zw), C(a, r, zw), C(a, r, zw - bar), C(a, 0, zw - bar)], trim, 1);
    push([C(a, 0, z0 + h * 0.1), C(a, r, z0 + h * 0.1), C(a, r, z0), C(a, 0, z0)], trim, 1);
    push([C(a, r * 0.3, z0 + h * 0.5), C(a, r * 0.85, z0 + h * 0.5), C(a, r * 0.85, z0 + h * 0.47), C(a, r * 0.3, z0 + h * 0.47)], trim, 1);
  }
  push([C(0, R * 0.05, zw), C(Math.PI, R * 0.05, zw), C(Math.PI, R * 0.05, z0), C(0, R * 0.05, z0)], trim, 1);
  // the canopy: the drum's top band from the head of the wings to the doorway's head, in twelve facets
  for (let i = 0; i < 12; i++) {
    const a0 = i * Math.PI / 6, a1 = a0 + Math.PI / 6;
    push([C(a0, R * 1.03, top), C(a1, R * 1.03, top), C(a1, R * 1.03, zw), C(a0, R * 1.03, zw)], trim, 1);
  }
  // far first: the layer each part is pulled by rises as it comes nearer, and the painter draws them in this order
  if (eye) {
    const dist = (p) => Math.hypot(p.m[0] - eye[0], p.m[1] - eye[1]);
    parts.sort((p, q) => dist(q) - dist(p));
  }
  parts.forEach((p, i) => Q(p.pts, p.col, p.alpha, i * 0.25, p.ramp || null));
}

// A polygon cut to the part in front of the eye by NEAR_CUT tiles (the camera's own forward depth, cam.rawF, which is
// linear in position, so a crossing is found by interpolation), or null when none of it is. Off foot, as it was.
const NEAR_CUT = 0.0035;
// THE PROMPT'S RING (panels/oneworld-prompt.js PROMPT.style 'outline'): a pale line up the jambs and across the head,
// just outside the doorway, on the door F works on (`hl`, freelook-view.js owPromptOutline). As wide as the furniture's
// line in rooms (gl/house-style.js PROMPT_INK): about two pixels whatever the distance (RING_RAD is a pixel and a bit at
// the street's field of view, times two), so its width in tiles grows with the distance from the eye. In front of the leaves (`layer`), breathing as the brackets did.
const RING_RAD = 0.004, RING_MIN = 0.012 / TILE_M, RING_LAYER = 9;
function promptRing(d, at, plane, half, sill, top, Q, eye, now) {
  const m = at(0, plane, (sill + top) / 2);
  const dist = eye ? Math.hypot(m[0] - eye[0], m[1] - eye[1], m[2] - eye[2]) : 0.2;
  const w = Math.max(RING_MIN, dist * RING_RAD), c = promptInkNow(now / 1000);
  const fill = `rgb(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)})`;
  const R = (x0, x1, z0, z1) => Q([at(x0, plane, z1), at(x1, plane, z1), at(x1, plane, z0), at(x0, plane, z0)], fill, 1, RING_LAYER);
  R(-half - w, -half, sill, top + w);
  R(half, half + w, sill, top + w);
  R(-half, half, top, top + w);
}
// the two upright planes through the eye and an opening's jambs a and b, each as the way across it toward the other jamb;
// null from in the opening itself, where the planes turn over
function sightSides(eye, a, b, n) {
  if (n[0] * (a[0] - eye[0]) + n[1] * (a[1] - eye[1]) < 0.15 / TILE_M) return null;
  return [[a, b], [b, a]].map(([p, q]) => {
    const x = -(p[1] - eye[1]), y = p[0] - eye[0], s = x * (q[0] - p[0]) + y * (q[1] - p[1]) < 0 ? -1 : 1;
    return [x * s, y * s, 0];
  });
}
// and the level one through the eye and the opening's head, `p` a point on it, as the way across it to the opening
function sightHead(eye, p, n) {
  const out = n[0] * (p[0] - eye[0]) + n[1] * (p[1] - eye[1]), up = p[2] - eye[2];
  return [n[0] * up, n[1] * up, -out];
}
const clipSide = (pts, eye, [x, y, z]) => cutAt(pts, pts.map((p) => x * (p[0] - eye[0]) + y * (p[1] - eye[1]) + z * (p[2] - eye[2])));
function clipNear(cam, pts) {
  if (!(cam.nearMax > 0) || !cam.rawF) return pts;
  return cutAt(pts, pts.map((p) => cam.rawF(p[0], p[1], p[2]) - NEAR_CUT));
}
// a polygon cut to where `f`, one number a corner, is above 0; null when nothing's left
function cutAt(pts, f) {
  if (f.every((v) => v > 0)) return pts;
  if (f.every((v) => v <= 0)) return null;
  const out = [];
  for (let i = 0; i < pts.length; i++) {
    const j = (i + 1) % pts.length, a = pts[i], b = pts[j], fa = f[i], fb = f[j];
    if (fa > 0) out.push(a);
    if ((fa > 0) !== (fb > 0)) { const t = fa / (fa - fb); out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]); }
  }
  return out.length >= 3 ? out : null;
}

// A BOX IN A LEAF'S OWN FRAME: `pt(f, z, o)` is `f` across the leaf, height `z`, `o` tiles out of its plane. A bar from
// f0 to f1 and za to zb, th either side of the plane: its four edges where they face the eye, shaded by which way they
// face, then the face toward the eye, so every leaf, stile and bar has a thickness and holds up edge-on. `sees(a, b)`:
// the eye is on b's side of a.
// the sky light's way across the ground (unit), for boxer's faces
const LIGHT = [0.6, -0.8];
function boxer(pt, sees, Q) {
  return (f0, f1, za, zb, col, layer, th, skin = null, alpha = 1) => {
    const fm = (f0 + f1) / 2, zc = (za + zb) / 2, side = shade(col, 0.55), top = shade(col, 1.3), foot = shade(col, 0.42);
    if (sees(pt(fm, zc), pt(f0, zc))) Q([pt(f0, zb, -th), pt(f0, zb, th), pt(f0, za, th), pt(f0, za, -th)], side, alpha, layer);
    if (sees(pt(fm, zc), pt(f1, zc))) Q([pt(f1, zb, -th), pt(f1, zb, th), pt(f1, za, th), pt(f1, za, -th)], side, alpha, layer);
    if (sees(pt(fm, zc), pt(fm, zb))) Q([pt(f0, zb, -th), pt(f1, zb, -th), pt(f1, zb, th), pt(f0, zb, th)], top, alpha, layer);
    if (sees(pt(fm, zc), pt(fm, za))) Q([pt(f0, za, -th), pt(f1, za, -th), pt(f1, za, th), pt(f0, za, th)], foot, alpha, layer);
    const sg = sees(pt(fm, zc, 0), pt(fm, zc, th)) ? 1 : -1;
    // ⚠ NOT FLAT. The face is lit by which way it turns to the sky light (a leaf swung toward it brightens, away
    // dims), and graded top to foot, lighter under the sky and darker where the doorway's foot shades it.
    const p0 = pt(fm, zc, 0), p1 = pt(fm, zc, sg * th), nx = p1[0] - p0[0], ny = p1[1] - p0[1], nl = Math.hypot(nx, ny) || 1;
    const lit = 0.86 + 0.2 * ((nx * LIGHT[0] + ny * LIGHT[1]) / nl), face = shade(col, lit);
    const ramp = skin ? null : [shade(face, 1.12), shade(face, 0.74)];
    Q([pt(f0, zb, sg * th), pt(f1, zb, sg * th), pt(f1, za, sg * th), pt(f0, za, sg * th)], face, alpha, layer + 0.5, ramp, skin);
  };
}
// whether the eye is on the far side of b from a, for boxer
const seesFrom = (eye) => (from, to) => !eye || ((to[0] - from[0]) * (eye[0] - to[0]) + (to[1] - from[1]) * (eye[1] - to[1]) + (to[2] - from[2]) * (eye[2] - to[2])) > 0;
// GLASS THAT READS AS GLASS: the pane, then a faint sky-lit streak across it, brighter by day, so a clear door is a
// sheet you can see is there and still see through. `pt` as boxer's; the streak sits a hair out on the eye's side.
function glassPane(pt, sees, Q, f0, f1, za, zb, pane, see, night, layer = 0) {
  Q([pt(f0, zb), pt(f1, zb), pt(f1, za), pt(f0, za)], pane[1], see, layer, pane);
  const sg = sees(pt((f0 + f1) / 2, (za + zb) / 2, 0), pt((f0 + f1) / 2, (za + zb) / 2, 1e-4)) ? 1 : -1, o = sg * 2e-4;
  const h = zb - za, w = f1 - f0, a = night ? 0.06 : 0.14, hi = night ? 'rgb(214,206,188)' : 'rgb(236,242,246)';
  for (const [s0, s1, k] of [[0.18, 0.34, 1], [0.4, 0.46, 0.7]]) {
    const x0 = f0 + w * s0, x1 = f0 + w * s1, lean = w * 0.22;
    Q([pt(x0 + lean, zb - h * 0.04, o), pt(x1 + lean, zb - h * 0.04, o), pt(x1 - lean * 0.2, za + h * 0.3, o), pt(x0 - lean * 0.2, za + h * 0.3, o)], hi, a * k, layer + 0.25);
  }
}
// THE THRESHOLD: a metal sill plate across the doorway's foot, standing a couple of centimetres proud, from just inside
// the leaves to the face of the reveal, so the doorway has a floor edge from any side
// THE PLAIN HOLOLOCK (kind 'hololock'): the steel pair a flat's front door is indoors (gl/room-lock.js), in the same
// colours and at the same heights, so the street door and the one inside are one door. A raised plate on each leaf, a
// kick plate, the amber hazard band at hand height, a dark seam and the lock's light down the meeting edge (LOCK_HUE).
function hololockPair({ d, Q, at, sees, half, z0, z1, open, night, locked }) {
  const T = LEAF_TH / TILE_M, lit = night ? 0.72 : 1, m = (y) => z0 + y / TILE_M, top = (y) => z1 - y / TILE_M;
  const steel = shade('#343a44', lit * 1.15), plate = shade('#4a525e', lit * 1.1), kick = shade('#1c2026', lit), hazard = shade('#e0a020', lit);
  const glow = locked ? 'rgb(255,42,79)' : 'rgb(47,243,192)', seam = 'rgb(12,14,18)';
  const inner = GAP + (half - GAP) * open * 0.92, w = half - GAP;
  for (const s of [-1, 1]) {
    if (half - inner < 0.002) continue;
    const a = s * inner, b = s * half;
    // f runs 0 at the jamb to 1 at the meeting edge; metres across the leaf as a fraction of it
    const box = boxer((f, z, o) => at(b + (a - b) * f, d.plane + s * T * 0.6 + (o || 0), z), sees, Q);
    const fx = (mm) => Math.min(0.49, (mm / TILE_M) / w);
    box(0, 1, z0, z1, steel, 0, T * 1.3);
    box(fx(0.07), 1 - fx(0.07), m(0.36), top(0.14), plate, 1, T * 1.45);
    box(fx(0.03), 1 - fx(0.03), m(0.03), m(0.26), kick, 1, T * 1.45);
    box(fx(0.07), 1 - fx(0.07), m(1.0), m(1.1), hazard, 2, T * 1.55);
    box(1 - fx(0.008), 1, z0, z1, seam, 2, T * 1.5);
    box(1 - fx(0.05), 1 - fx(0.02), m(0.5), top(0.3), glow, 3, T * 1.6);
  }
}
// A DOOR IN A STYLE OF ITS OWN (client/shared/door-styles.js): the leaves that table draws, in metres, stood in this
// doorway. The same table draws the building's doors indoors (gl/room-lock.js styledLeaves), so the two match. Every part
// is as proud of one face as of the other, so a door is the same from both sides; the lock's light is LOCK_HUE's.
// FINE_FAR: past this far off (tiles) the rivets and the plates' thin edges are left out, which are most of the quads.
const FINE_FAR = 0.4, GAIN = { matte: 1, satin: 1.12, metal: 1.28, lock: 1, lamp: 1 };
function styledLeaves({ d, Q, at, sees, half, top, sill, open, pane, L, see, night, now, eye, locked, opaque }, style) {
  const M = 1 / TILE_M, hm = half * TILE_M, H = (top - sill) * TILE_M, T = LEAF_TH * M, lit = night ? 0.72 : 1;
  const list = doorLeaves(style, { half: hm, H, glass: !opaque, body: L?.leaf, trim: L?.trim });
  if (!list) return;
  const mid = at(0, d.plane, (sill + top) / 2), near = !eye || Math.hypot(mid[0] - eye[0], mid[1] - eye[1], mid[2] - eye[2]) < FINE_FAR;
  const sg = sees(mid, at(0, d.plane + 1e-4, (sill + top) / 2)) ? 1 : -1, glow = locked ? 'rgb(255,42,79)' : 'rgb(47,243,192)';
  for (const l of list) {
    const go = (x, y) => { const [X, Y] = slid(l, x, y, open, hm, H); return [X * M, sill + Y * M]; };
    // the glass first, so what's fixed to it lies over it
    for (const p of [...l.parts.filter((q) => q.m === 'glass'), ...l.parts.filter((q) => q.m !== 'glass')]) {
      if (p.fine && !near) continue;
      const col = p.m === 'lock' ? glow : shade(p.hex, lit * (GAIN[p.m] || 1)), lay = p.d / 0.005, th = T + p.d * M;
      if (p.poly) { const c = p.poly.map(([x, y]) => go(x, y)); Q(c.map(([x, z]) => at(x, d.plane + sg * th, z)), col, 1, lay + 0.5); continue; }
      const [x0, z0] = go(p.x0, p.y0), [x1, z1] = go(p.x1, p.y1), pt = (f, z, o) => at(x0 + (x1 - x0) * f, d.plane + (o || 0), z);
      // gathered at the edge, only the leaf itself is worth its quads
      if ((x1 - x0 < 1e-4 || z1 - z0 < 1e-4) && p.d > 0) continue;
      if (p.m === 'glass') { glassPane(pt, sees, Q, 0, 1, z0, z1, pane, Math.max(see, 0.42), night, 0); continue; }
      if (p.d > 0 && (p.d < 0.014 || p.fine) && !near) { Q([pt(0, z1, sg * th), pt(1, z1, sg * th), pt(1, z0, sg * th), pt(0, z0, sg * th)], col, 1, lay + 0.5); continue; }
      boxer(pt, sees, Q)(0, 1, z0, z1, col, lay, th);
    }
  }
}
// THE SECURE PAIR (kind 'vault'): the hololock's steel pair made dearer. Gunmetal leaves in a brass border, two raised
// panels a leaf, a lit strip down each meeting stile in the lock's colour (gl/room-lock.js LOCK_HUE), and three bolts
// on the left leaf. Locked, the bolts are shot across the seam into keepers on the right leaf, so the pair is one barred
// piece; unlocked they're drawn back into their own leaf and ride with it as it slides.
function vaultPair({ d, Q, at, sees, half, z0, z1, open, L, night, locked }) {
  const T = LEAF_TH / TILE_M, h = z1 - z0, lit = night ? 0.72 : 1;
  const steel = shade(L?.leaf || '#2a2f37', lit * 1.1), panel = shade(L?.leaf || '#2a2f37', lit * 1.45), brass = shade(L?.trim || '#c9a24a', lit);
  const glow = locked ? 'rgb(255,42,79)' : 'rgb(47,243,192)', boltCol = shade('#9aa2ac', lit), seam = 'rgb(12,14,18)';
  const plane = (s, o) => d.plane + s * T * 0.6 + (o || 0);
  const inner = GAP + (half - GAP) * open * 0.92, ROWS = [0.2, 0.5, 0.8];
  for (const s of [-1, 1]) {
    if (half - inner < 0.002) continue;
    const a = s * inner, b = s * half;
    // f runs 0 at the jamb to 1 at the meeting edge
    const box = boxer((f, z, o) => at(b + (a - b) * f, plane(s, o), z), sees, Q);
    box(0, 1, z0, z1, steel, 0, T * 1.3);
    // the brass border round the face, and the lit strip down the meeting stile
    box(0, 0.06, z0, z1, brass, 1, T * 1.45); box(0.94, 1, z0, z1, brass, 1, T * 1.45);
    box(0.06, 0.94, z1 - h * 0.035, z1, brass, 1, T * 1.45); box(0.06, 0.94, z0, z0 + h * 0.05, brass, 1, T * 1.45);
    box(0.955, 0.975, z0 + h * 0.1, z1 - h * 0.1, glow, 2, T * 1.55);
    // two raised panels a leaf, each in a brass bead, between the bolt rows; a kick plate under them
    for (const [y0, y1] of [[0.29, 0.45], [0.55, 0.71]]) {
      box(0.14, 0.86, z0 + h * y0, z0 + h * y1, brass, 1, T * 1.4);
      box(0.16, 0.84, z0 + h * (y0 + 0.012), z0 + h * (y1 - 0.012), panel, 2, T * 1.5);
    }
    box(0.08, 0.92, z0 + h * 0.06, z0 + h * 0.15, shade(brass, 0.8), 1, T * 1.4);
    // the right leaf's keepers: a brass collar by the meeting edge at each bolt's height
    if (s > 0) for (const y of ROWS) box(0.8, 0.96, z0 + h * (y - 0.03), z0 + h * (y + 0.03), brass, 2, T * 1.7);
  }
  // the bolts: drawn back, each stops short of its own stile; shot, each runs across the seam into its keeper
  const x0 = -inner - half * 0.6, x1 = locked && open < 0.02 ? half * 0.17 : -inner - half * 0.06;
  if (x1 > x0) for (const y of ROWS) {
    const zc = z0 + h * y, bh = h * 0.022;
    const box = boxer((f, z, o) => at(x0 + (x1 - x0) * f, plane(-1, o), z), sees, Q);
    box(0, 1, zc - bh, zc + bh, boltCol, 3, T * 2);
    box(0, 0.06, zc - bh * 1.7, zc + bh * 1.7, brass, 3, T * 2.1);   // its throw knob
    box(0.94, 1, zc - bh * 1.15, zc + bh * 1.15, seam, 3, T * 2.05);
  }
}
// THE GLASS HOLOLOCK (kind 'glasslock'): the hololock's steel pair, mostly bulletproof glass. Each leaf is a broad steel
// stile at the jamb, a head rail and a kick plate, and between them GL_BANDS bands of thick laminated glass in steel
// rails. A band ends in a steel tongue with the lock's light down it (gl/room-lock.js LOCK_HUE: red locked, teal not),
// and the bands step past the middle in turn, the left leaf's on the even bands and the right's on the odd, so shut
// the two leaves interleave like fingers and the seam is a zigzag. Opening, each band draws back toward its jamb.
// An amber band across the glass at hand height, the steel pair's hazard band, so nobody walks into it.
// `crest: 'solenne'` (the Solenne's): black lacquer and gold, the Solenne's sunrise etched across the pair, split down
// the seam so each leaf takes its half away as it opens, and a gilt plate lettered SOLENNE in place of the amber band.
// `crest: 'embassy'` (the Embassy Hotel's): the same pair in dark bronze with gilt hairlines and warm smoked glass,
// under the hotel's fanlight (drawn by the caller); no lock light and no amber band, as the Solenne's.
const GL_BANDS = 5;
function glassLockPair({ d, Q, at, sees, half, top, z0, z1, open, pane, L, night, see, locked, inside }) {
  const T = LEAF_TH / TILE_M, h = z1 - z0, lit = night ? 0.72 : 1, emb = L?.crest === 'embassy', sol = L?.crest === 'solenne' || emb;
  const steel = shade(emb ? '#5e4428' : sol ? '#16171b' : (L?.leaf || '#3a414c'), lit * (sol ? 1 : 1.1)), dark = shade(emb ? '#2e2214' : '#1c2026', lit);
  const metal = shade(emb ? '#d2ab5a' : L?.trim || (sol ? '#c9a14a' : '#5a6370'), lit), glow = locked ? 'rgb(255,42,79)' : 'rgb(47,243,192)';
  // bulletproof glass: a little green in its thickness, clear to look through
  // (the Solenne's is clear, near enough: a green cast muddied the gilt sunrise behind it)
  const tint = emb ? (night ? ['rgb(150,136,112)', 'rgb(84,74,58)'] : ['rgb(176,166,146)', 'rgb(100,90,72)']) : sol ? (night ? ['rgb(160,162,166)', 'rgb(96,98,102)'] : ['rgb(184,190,194)', 'rgb(104,110,114)']) : night ? ['rgb(150,170,160)', 'rgb(92,110,104)'] : ['rgb(170,192,186)', 'rgb(96,118,112)'];
  const glassCol = (night ? tint.map(warm) : tint), edge = shade('#4e7a6e', lit * 1.1);
  const plane = (s, o) => d.plane + s * T * 0.6 + (o || 0);
  const span = (s, xa, xb) => { const pt = (f, z, o) => at(xa + (xb - xa) * f, plane(s, o), z); return { pt, box: boxer(pt, sees, Q) }; };
  const tw = half * 0.2, stile = half * 0.13, tongue = half * 0.045, sh = (half + tw) * open * 0.92;
  const gz0 = z0 + h * 0.11, gz1 = z1 - h * 0.05, bh = (gz1 - gz0) / GL_BANDS, rail = bh * 0.07;
  // THE HEAD the leaves run in: a fixed steel rail from their tops to the doorway's own head, under no fanlight. They stop
  // short of it (HEAD), and that strip was open to the room, 14 cm of it over a shop door (2026-12-29). From inside, the
  // room's own wall is there.
  if (!inside && !L?.fanlight && top - z1 > 0.0005) span(0, -half, half).box(0, 1, z1, top, steel, 1, T * 1.6);
  for (const s of [-1, 1]) {
    const jamb = s * half, inner = s * (half - stile);
    // the band's meeting end shut: past the middle on this leaf's own bands, short of it on the other's
    const reach = (i) => ((i % 2 === 0) === (s < 0) ? s * -tw : s * tw);
    const endOf = (i) => { const e = reach(i) + s * sh; return s < 0 ? Math.max(e, inner) : Math.min(e, inner); };
    const lo = (a, b) => (s < 0 ? [a, b] : [b, a]);
    // the stile at the jamb, the head rail as far as the top band reaches and the kick plate as far as the bottom one
    const topE = endOf(GL_BANDS - 1), footE = endOf(0);
    span(s, ...lo(jamb, inner)).box(0, 1, z0, z1, steel, 1, T * 1.3);
    if (Math.abs(topE - inner) > 0.002) span(s, ...lo(inner, topE)).box(0, 1, z1 - h * 0.05, z1, steel, 1, T * 1.3);
    if (Math.abs(footE - inner) > 0.002) span(s, ...lo(inner, footE)).box(0, 1, z0, gz0, steel, 1, T * 1.3);
    // a seam down the stile and the kick plate's dark face, the plain pair's
    span(s, ...lo(jamb + s * -stile * 0.35, jamb + s * -stile * 0.4)).box(0, 1, z0 + h * 0.03, z1 - h * 0.03, dark, 2, T * 1.35);
    if (Math.abs(footE - inner) > 0.002) span(s, ...lo(inner, footE)).box(0.04, 0.96, z0 + h * 0.015, gz0 - h * 0.02, dark, 2, T * 1.35);
    for (let i = 0; i < GL_BANDS; i++) {
      const za = gz0 + bh * i, zb = za + bh, e = endOf(i);
      if (Math.abs(e - inner) < 0.002) continue;
      const tip = e - s * tongue, G = span(s, ...lo(inner, tip));
      // the glass, and its thickness showing as a green line along the tongue
      glassPane(G.pt, sees, Q, 0, 1, za + rail, zb - rail, glassCol, Math.max(see, 0.42), night);
      // (the Solenne's has no green edge and no lock light: a gold hairline down the tongue, so the sunrise is the door)
      if (!sol) span(s, ...lo(tip - s * tongue * 0.25, tip)).box(0, 1, za + rail, zb - rail, edge, 1, T * 0.9);
      // the rail under the band, and over the top one
      G.box(0, 1, za, za + rail, steel, 1, T * 1.2);
      if (i === GL_BANDS - 1) G.box(0, 1, zb - rail, zb, steel, 1, T * 1.2);
      // the tongue: steel, with the lock's light let into its face
      const P = span(s, ...lo(tip, e));
      P.box(0, 1, za, zb, steel, 2, T * 1.4);
      if (sol) P.box(0.44, 0.56, za + bh * 0.08, zb - bh * 0.08, metal, 3, T * 1.5);
      else P.box(0.3, 0.7, za + bh * 0.14, zb - bh * 0.14, glow, 3, T * 1.5);
      // the amber band at hand height (or the Solenne's plate, drawn below), cut by the tongues
      if (!sol && i === 2) span(s, ...lo(inner, tip)).box(0, 1, za + bh * 0.42, za + bh * 0.5, shade('#e0a020', lit), 2, T * 0.4);
    }
  }
  if (sol && !emb) solenneCrest({ at, plane, sees, Q, half, gz0, gz1, sh, metal, lit, night, T, see, inside });
}
// THE SOLENNE'S SUNRISE, etched in the pair: a half sun on a stepped horizon with rays fanned over it in gilt, frosted
// rays between them, and a ring round the lot; under it a gilt plate lettered SOLENNE. Each half rides its own leaf.
function solenneCrest({ at, plane, sees, Q, half, gz0, gz1, sh, metal, lit, night, T, inside }) {
  const H = gz1 - gz0, zc = gz0 + H * 0.56, R = Math.min(half * 0.62, H * 0.3), frost = night ? 'rgb(220,214,200)' : 'rgb(240,244,246)';
  const gold = metal, deep = shade(metal, 0.7);
  for (const s of [-1, 1]) {
    // a point at (x across from the seam, z up) on this leaf, slid with it. Both halves on one plane, or they don't
    // meet at the seam from close to; from the street `layer` says what's over what.
    // ⚠ FROM INSIDE NOTHING IS LAYERED, so depth alone decides, and half the sunrise was behind its own glass. In there both
    // halves stand on your side of the pair, clear of the tongues (a leaf's 0.6 T and their 1.5).
    const side = inside ? (sees(at(0, plane(0), zc), at(0, plane(0, 1e-4), zc)) ? 1 : -1) : 0;
    const pt = (x, z, o = 0) => at(x + s * sh, inside ? plane(0, side * (T * 2.2 + Math.abs(o))) : plane(0, o), z);
    const k = (x) => (s < 0 ? Math.min(x, 0) : Math.max(x, 0));
    const fan = (a0, a1, r0, r1, col, alpha, layer) => {
      const p = (a, r) => pt(k(Math.cos(a) * r), zc + Math.sin(a) * r);
      Q([p(a0, r1), p(a1, r1), p(a1, r0), p(a0, r0)], col, alpha, layer);
    };
    // only this leaf's half: angles from the seam's vertical outward to the horizon on its side
    const A0 = Math.PI / 2, A1 = s < 0 ? Math.PI : 0, N = 9;
    const ang = (t) => A0 + (A1 - A0) * t;
    // the rays, alternately gilt and frosted, from just off the sun to the ring
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N, m = (t0 + t1) / 2, w = (t1 - t0) * (i % 2 ? 0.5 : 0.22);
      fan(ang(m - w), ang(m + w), R * 0.42, R * (i % 2 ? 0.9 : 1), i % 2 ? frost : gold, i % 2 ? 0.32 : 0.92, 4);
    }
    // the sun: a half disc in gilt, a deeper core, and the ring round the crest
    for (let i = 0; i < 8; i++) { const a = ang(i / 8), b = ang((i + 1) / 8); fan(a, b, 0, R * 0.34, gold, 0.95, 4.5); fan(a, b, R * 0.2, R * 0.24, deep, 1, 5); fan(a, b, R * 1.02, R * 1.07, gold, 0.95, 4.5); }
    // the stepped horizon the sun rises over
    for (const [x0, x1, dz] of [[0, R * 1.07, 0], [0, R * 0.8, -H * 0.025], [0, R * 0.5, -H * 0.05]]) {
      const a = k(s * x0), b = k(s * x1), za = zc + dz - H * 0.012, zb = zc + dz;
      Q([pt(a, zb), pt(b, zb), pt(b, za), pt(a, za)], gold, 0.95, 4.5);
    }
    // the plate under it, its half of the lettering
    const pz0 = gz0 + H * 0.16, pz1 = pz0 + H * 0.075, pw = half * 0.5, x0 = 0, x1 = s * pw;
    const box = boxer((f, z, o) => pt(x0 + (x1 - x0) * f, z, o || 0), sees, Q);
    box(0, 1, pz0, pz1, deep, 4, T * 0.5);
    // read from inside, the leaf on your left is the street's right
    const left = inside ? s > 0 : s < 0, inset = H * 0.008, xo = x1 - s * inset, [l, r] = left ? [xo, x0] : [x0, xo], lo = T * 0.6 * s;
    Q([pt(l, pz1 - inset, lo), pt(r, pz1 - inset, lo), pt(r, pz0 + inset, lo), pt(l, pz0 + inset, lo)], gold, 1, 5, null, letterSkin('SOLENNE', gold, deep, left));
  }
}
// half of a gilt plate's lettering, `left` the left half: the word spread across both halves, cut at the seam
function letterSkin(word, metal, ink, left) {
  const key = 'plate|' + word + '|' + metal + '|' + (left ? 'l' : 'r');
  let sk = skins.get(key);
  if (sk || typeof document === 'undefined') return sk || null;
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 64;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.fillStyle = metal; g.fillRect(0, 0, 256, 64);
  g.fillStyle = shade(metal, 1.3); g.fillRect(0, 0, 256, 6);
  g.translate(left ? 0 : -256, 0);
  g.fillStyle = ink; g.font = 'bold 40px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  // spaced capitals, deco: each letter placed by hand across the 512 the two halves make
  [...word].forEach((c, i) => g.fillText(c, 512 * (i + 0.5) / word.length, 35));
  sk = { key, img: cv };
  skins.set(key, sk);
  return sk;
}
function threshold(at, d, half, sill, metal, Q, eye) {
  const M = 1 / TILE_M, y0 = d.plane - 0.1 * M, y1 = d.plane + 0.08 * M, z1 = sill + 0.022 * M;
  const pt = (f, z, o) => at(-half + 2 * half * f, (y0 + y1) / 2 + (o || 0), z);
  boxer(pt, seesFrom(eye), Q)(0, 1, sill, z1, metal, 3, (y1 - y0) / 2);
}

// a colour as a warm-neutral grey of its own brightness, scaled by k
function grey(c, k) {
  const [r, g, b] = (shade(c, 1).match(/\d+/g) || [128, 128, 128]).map(Number), y = 0.3 * r + 0.59 * g + 0.11 * b;
  return shade(`rgb(${y * 1.03},${y},${y * 0.95})`, k);
}
// a grey pane lit from behind by lamps: the same brightness, gone amber
function warm(c) {
  const [r, g, b] = (shade(c, 1).match(/\d+/g) || [128, 128, 128]).map(Number);
  return shade(`rgb(${r * 1.18},${g},${b * 0.62})`, 1);
}
// a colour as rgb() scaled by k, from #rrggbb or rgb()
function shade(c, k) {
  let r, g, b;
  const m = /^#?([0-9a-f]{6})$/i.exec(String(c).trim());
  if (m) { const n = parseInt(m[1], 16); r = n >> 16; g = (n >> 8) & 255; b = n & 255; }
  // ⚠ DECIMALS: grey() hands this rgb(66.95,65,61.75), and \d+ alone read that as 66, 95, 65: a lime green door
  else { const q = String(c).match(/\d+(?:\.\d+)?/g) || [128, 128, 128]; [r, g, b] = q.map(Number); }
  const f = (v) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
// the pull's plate: a metal plate, darker edge, and the letters on it in a serif, cut a shade darker than the plate
const skins = new Map();
function monogramSkin(text, metal) {
  const key = 'mono|' + text + '|' + metal;
  let sk = skins.get(key);
  if (sk || typeof document === 'undefined') return sk || null;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 128;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.fillStyle = shade(metal, 0.6); g.fillRect(0, 0, 64, 128);
  g.fillStyle = metal; g.fillRect(4, 4, 56, 120);
  g.fillStyle = shade(metal, 1.25); g.fillRect(4, 4, 56, 10);
  g.fillStyle = shade(metal, 0.45);
  g.font = 'bold 54px Georgia, "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 32, 66);
  sk = { key, img: cv };
  skins.set(key, sk);
  return sk;
}

// The S pull: a cast gold S on two rosette mounts, over the leaf's own glass, drawn with a lit edge, a shadow side,
// an engraved line down its spine, a ball finial at each end and a scroll curled inside each bowl. `flip` mirrors
// it for the left leaf. ⚠ The card's ground is the glass, since a skin is painted opaque over its quad.
function sHandleSkin(metal, glassCol, flip) {
  const key = 'shandle|' + metal + '|' + glassCol + '|' + (flip ? 1 : 0);
  let sk = skins.get(key);
  if (sk || typeof document === 'undefined') return sk || null;
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 256;
  const g = cv.getContext('2d');
  if (!g) return null;
  g.fillStyle = glassCol; g.fillRect(0, 0, 64, 256);
  if (flip) { g.translate(64, 0); g.scale(-1, 1); }
  const hi = shade(metal, 1.45), lo = shade(metal, 0.5);   // no dark outline round the gold
  const S = () => { g.beginPath(); g.moveTo(44, 26); g.bezierCurveTo(8, 10, 6, 112, 32, 128); g.bezierCurveTo(58, 144, 56, 246, 20, 230); };
  // the mounts: a stepped rosette top and bottom, with a stem out to the bar
  for (const y of [40, 216]) {
    g.fillStyle = metal; g.beginPath(); g.arc(32, y, 11, 0, 7); g.fill();
    g.fillStyle = lo; for (let i = 0; i < 8; i++) { const t = i * Math.PI / 4; g.beginPath(); g.arc(32 + Math.cos(t) * 8, y + Math.sin(t) * 8, 2, 0, 7); g.fill(); }
    g.fillStyle = hi; g.beginPath(); g.arc(30, y - 2, 4, 0, 7); g.fill();
  }
  g.lineCap = 'round'; g.lineJoin = 'round';
  // the shadow it casts on the glass, then the bar: dark edge, body, lit edge, engraved spine
  g.strokeStyle = metal; g.lineWidth = 11; S(); g.stroke();
  g.save(); g.translate(-2, -1); g.strokeStyle = hi; g.lineWidth = 3; S(); g.stroke(); g.restore();
  g.strokeStyle = lo; g.lineWidth = 1.2; S(); g.stroke();
  // a scroll curled inside each bowl, and fine hatching across the waist
  g.strokeStyle = lo; g.lineWidth = 2;
  g.beginPath(); g.arc(30, 70, 9, 0.2, 4.6); g.stroke();
  g.beginPath(); g.arc(34, 186, 9, 3.3, 7.8); g.stroke();
  for (let i = -3; i <= 3; i++) { g.beginPath(); g.moveTo(26 + i * 2, 122 + i); g.lineTo(38 + i * 2, 134 + i); g.stroke(); }
  // the finials: a ball at each end with a lit cap
  for (const [x, y] of [[44, 26], [20, 230]]) {
    g.fillStyle = metal; g.beginPath(); g.arc(x, y, 7.5, 0, 7); g.fill();
    g.fillStyle = hi; g.beginPath(); g.arc(x - 2.5, y - 2.5, 3, 0, 7); g.fill();
  }
  sk = { key, img: cv };
  skins.set(key, sk);
  return sk;
}
