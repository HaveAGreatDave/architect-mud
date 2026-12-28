// A RAM-AIR PARACHUTE, DRAWN IN THE CITY (docs/proposals/skydiving.md): the pilot chute and the bag going up, the canopy
// filling, the wing with its cells and its lines, and the heap it makes on the ground.
//
// `v.chutes` is a list, and drawChutes puts each into the frame's depth-tested solids (windshield.js BAY_SINK), with its lines
// and its ink as strokes. It decides nothing: how full it is, how it's banked and what the hands are doing are
// client/shared/skydive.js's numbers, handed over by whoever's flying it.
//
//   { x, y, z     the harness, between the shoulders, in absolute tiles
//     yaw         the way it flies, radians, 0 north, clockwise
//     side, bank  how far you've swung out under it, and the wing's own bank (radians, right is over 0)
//     swing       how far you've swung forward under it (radians)
//     fill        0 the bag's just open .. 1 flying; `pack` 0..1 in place of it while the bag's still going up
//     from        [x, y, z], the way it streams while it fills: against your fall
//     left, right 0..1, how far down each toggle is
//     rise        0..1, the front risers pulled
//     stall       true when it's given up
//     down        0..1, lying down behind you after the landing; `floor` the ground's z in tiles
//     look        an index into PAINT, or [main, second, third] colours
//     slide       0 the slider's up at the wing .. 1 down over your head }
//
// ⚠ TRUE SIZE. Everything in here is metres until the last line, which takes them to tiles by the ruler. The wing is DIVE.area and hangs
// DIVE.lines over you, so what's drawn is what's flown.
import { emitWire } from '../windshield.js';
import { actorPoseAt, actorPoseJoints, ACTOR_BONE as B } from '../actor3d.js';
import { DIVE } from '../../../../shared/skydive.js';
import { m2t, FT_M } from '../../../../shared/world-scale.js';
import { skyZ } from '../../../../shared/skydive-world.js';

const ASPECT = 2.15, SPAN = Math.sqrt(DIVE.area * ASPECT), CHORD = DIVE.area / SPAN, L = DIVE.lines;
const RIBS = 15;                       // 7 cells, each split by a rib with no lines on it
const ARC = SPAN / L;                  // the lines are all one length, so the span is an arc round you
// the section, nose to tail: how far along, the top skin and the bottom, over the chord
const SEC = [[0, 0.052, -0.012], [0.04, 0.095, -0.022], [0.14, 0.135, -0.02], [0.3, 0.148, -0.012], [0.5, 0.126, -0.006], [0.7, 0.083, -0.002], [0.86, 0.042, 0], [1, 0.004, 0]];
const NS = SEC.length;
export const PAINT = [
  [[232, 92, 38], [238, 234, 224], [44, 48, 62]],
  [[34, 104, 186], [238, 234, 224], [240, 178, 40]],
  [[196, 38, 48], [32, 34, 42], [238, 234, 224]],
  [[242, 188, 44], [38, 40, 52], [232, 92, 38]],
  [[40, 148, 112], [238, 234, 224], [30, 58, 74]],
  [[196, 62, 140], [44, 40, 74], [96, 206, 214]],
];
const STRIPE = [0, 0, 1, 2, 1, 0, 0];  // which paint each cell takes
const KEY = (() => { const l = Math.hypot(0.32, -0.42, 0.85); return [0.32 / l, -0.42 / l, 0.85 / l]; })();
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const mix = (a, b, k) => a + (b - a) * k;
const smooth = (k) => { k = clamp(k, 0, 1); return k * k * (3 - 2 * k); };

// records and points are reused from frame to frame
const POOL = [];
let used = 0;
const rec = () => POOL[used++] || (POOL[used - 1] = { p: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], rgb: [0, 0, 0], a: 1 });
const TOP = [], BOT = [];
for (let i = 0; i < RIBS; i++) { TOP.push(SEC.map(() => [0, 0, 0])); BOT.push(SEC.map(() => [0, 0, 0])); }

// The way the lines run, from you up to the wing, as a unit vector (x east, y south, z up). The body hanging off them leans
// by the same one (skydive-view.js), so the two can't part.
export function chuteUp(c) {
  const sy = Math.sin(c.yaw || 0), cy = Math.cos(c.yaw || 0), fill = c.fill == null ? 1 : c.fill;
  const tiltF = -(c.swing || 0) - smooth(c.down || 0) * 1.42, tiltR = c.side || 0, a = Math.sin(tiltF), b = Math.sin(tiltR) * Math.cos(tiltF);
  let U = [sy * a + cy * b, -cy * a + sy * b, Math.cos(tiltF) * Math.cos(tiltR)];
  // while it fills it streams out against the fall, and comes up over you as it starts to fly
  if (c.from && fill < 1) { const k = Math.pow(1 - fill, 1.5), l = Math.hypot(...c.from) || 1; U = U.map((q, i) => mix(q, c.from[i] / l, k)); }
  return norm(U);
}
// Whose canopy it is, off their id, so everybody watching sees the same colours.
export function chuteLook(id) { let h = 7; for (const ch of String(id)) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % PAINT.length; }

// SOMEBODY ELSE FALLING. They come in with the air traffic (`cls: 'diver'`, plugins/flight/skydive.js diversNear), and they aren't
// an aircraft: this takes them out of the contacts before anything can draw a wing or a beacon on one, and hands them back
// as a person and a parachute. Every seat and the street go through here (windshield.js paintWindshield).
const DIVER_CLIP = { fall: 'skyFall', pack: 'skyPull', fill: 'skyOpen', canopy: 'skyCanopy' };
export function diversOut(v) {
  const list = v && v.contacts;
  if (!list || !v.mapCenter || !list.some((c) => c && c.cls === 'diver')) return v;
  const ox = v.mapCenter.x + (v.mapOffset?.x || 0), oy = v.mapCenter.y + (v.mapOffset?.y || 0), people = [], chutes = [], packs = [];
  for (const c of list) {
    if (!c || c.cls !== 'diver') continue;
    const m = Math.max(0, (c.alt || 0) * FT_M), z = skyZ(m), x = ox + (c.dx || 0), y = oy + (c.dy || 0), yaw = (c.hdg || 0) * Math.PI / 180, ph = c.diver?.phase || 'fall';
    people.push({ t: c.id, s: c.diver?.f ? 1 : 0, x, y, z, hd: Math.atan2(-Math.cos(yaw), Math.sin(yaw)), clip: DIVER_CLIP[ph] || 'skyFall', ph: 0, sky: 1 });
    if (c.diver?.pack || ph !== 'fall') packs.push({ ...people[people.length - 1], look: chuteLook(c.id), out: ph !== 'fall' });
    if (ph !== 'fall') chutes.push({ x, y, z: z + m2t(1.35), yaw, fill: ph === 'canopy' ? 1 : 0.5, ...(ph === 'pack' ? { pack: 0.7 } : {}), look: chuteLook(c.id), slide: 1, from: [0, 0, 1] });
  }
  return { ...v, contacts: list.filter((c) => c && c.cls !== 'diver'), roomPeople: [...(v.roomPeople || []), ...people], chutes: [...(v.chutes || []), ...chutes], packs: [...(v.packs || []), ...packs] };
}

export function drawChutes(ctx, cam, v, now, sink) {
  const list = v.chutes, packs = v.packs;
  if (!v.mapCenter || !(list?.length || packs?.length)) return;
  used = 0;
  for (const c of list || []) drawChute(ctx, cam, v, now, sink, c);
  for (const q of packs || []) drawPack(ctx, cam, v, sink, q);
}

// what both of these are painted with: lit faces into the frame's solids and ink strokes over them. `O`: where it is, off the window's middle
function brush(ctx, cam, v, sink, O) {
  const S = m2t(1), ox = cam.ox || 0, oy = cam.oy || 0;
  const hr = v.hour == null ? 12 : v.hour, dim = 1 - 0.46 * (hr < 5.5 || hr > 20 ? 1 : hr < 7 ? (7 - hr) / 1.5 : hr > 18.5 ? (hr - 18.5) / 1.5 : 0);
  const eye = [ox + (cam.ex || 0), oy + (cam.ey || 0), cam.EH || 0], far = Math.hypot(O[0] - eye[0], O[1] - eye[1], O[2] - eye[2]);
  const tri = (a, b, d, rgb, side) => {
    if (!sink) return;
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const nl = Math.hypot(nx, ny, nz);
    if (!(nl > 1e-16)) return;
    nx /= nl; ny /= nl; nz /= nl;
    const facing = nx * (eye[0] - a[0]) + ny * (eye[1] - a[1]) + nz * (eye[2] - a[2]);
    if (facing < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const q = nx * KEY[0] + ny * KEY[1] + nz * KEY[2];
    // two tones and a highlight, as the figures are lit; the underside glows a little, with the sky coming through it
    const lit = (side === 'under' ? (q > -0.2 ? 0.8 : 0.68) : q < 0.12 ? 0.62 : q < 0.62 ? 0.84 : 1.04) * dim, o = rec();
    for (let i = 0; i < 3; i++) { o.p[0][i] = a[i]; o.p[1][i] = b[i]; o.p[2][i] = d[i]; o.rgb[i] = clamp(rgb[i] * lit, 0, 255) | 0; }
    sink.push(o);
  };
  const quad = (a, b, d, e, rgb, side) => { tri(a, b, d, rgb, side); tri(a, d, e, rgb, side); };
  // strokes are from the eye's own ground point
  const px = (m) => clamp(m * S * (cam.FL || 600) / Math.max(0.05, far), 0.7, 9);
  const wire = (a, b, w, css, alpha = 1) => { if (Math.min(a[2], b[2]) > -50) emitWire(ctx, cam, [a[0] - ox, a[1] - oy, a[2]], [b[0] - ox, b[1] - oy, b[2]], w, css, alpha, { pull: 0.002, tag: 'chute' }); };
  return { tri, quad, px, wire, dim, far, eye };
}

// THE PACK ON YOUR BACK: a flat bag between the shoulder blades and the small of the back, with its flap in the canopy's colour
// and the handle on the right strap. It goes where the pose has put the spine, so it's on you head down, hanging or stood.
//   { x, y, z, hd, k, clip, ph   the record of whoever's wearing it, in absolute tiles
//     up                         which way their body stands, [x, y, z]
//     look, out                  whose canopy, and true once it's gone and the bag's empty }
const PACK_AT = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
function drawPack(ctx, cam, v, sink, q) {
  const pose = actorPoseAt(q.clip, clamp(q.ph || 0, 0, 0.999));
  if (!pose) return;
  const J = actorPoseJoints(pose), hip = J[B.pelvis], neck = J[B.neck], l = J[B.uarmL], r = J[B.uarmR], k = q.k || 1;
  const Y = norm(sub(neck, hip)), X0 = sub(l, r), X = norm(sub(X0, scale(Y, dot(X0, Y)))), Z = cross(X, Y);   // his left, up his back, out of his chest
  const ch = Math.cos(q.hd || 0), sh = Math.sin(q.hd || 0), S = m2t(1) * k, O = [q.x - v.mapCenter.x, q.y - v.mapCenter.y, q.z];
  const U = q.up || [0, 0, 1], al = Math.hypot(U[0], U[1]), ax = al > 1e-4 ? -U[1] / al : 0, ay = al > 1e-4 ? U[0] / al : 0, cs = U[2], sn = al;
  const at = (x, y, z) => {
    const m = add(add(add(hip, scale(X, x)), scale(Y, y)), scale(Z, z));
    // his left, his front and up, on to the map; then over with the lean, about his feet
    const e = m[0] * sh + m[2] * ch, n = -m[0] * ch + m[2] * sh, h = m[1], d = (ax * e + ay * n) * (1 - cs);
    return [O[0] + (e * cs + ay * h * sn + ax * d) * S, O[1] + (n * cs - ax * h * sn + ay * d) * S, O[2] + (h * cs + (ax * n - ay * e) * sn) * S];
  };
  const { quad, px, wire, dim, eye } = brush(ctx, cam, v, sink, O), BAG = [46, 50, 64], paint = Array.isArray(q.look) ? q.look : PAINT[(q.look || 0) % PAINT.length];
  const deep = q.out ? 0.07 : 0.15, lo = PACK_AT.map(([a, b]) => at(a * 0.15, 0.27 + b * 0.2, -0.1)), hi = PACK_AT.map(([a, b]) => at(a * 0.13, 0.27 + b * 0.18, -0.1 - deep));
  for (let i = 0; i < 4; i++) { const e = (i + 1) % 4; quad(lo[i], lo[e], hi[e], hi[i], BAG); }
  quad(hi[0], hi[1], hi[2], hi[3], q.out ? [30, 32, 42] : BAG);
  if (!q.out) quad(at(-0.13, 0.27, -0.104 - deep), at(0.13, 0.27, -0.104 - deep), at(0.13, 0.45, -0.104 - deep), at(-0.13, 0.45, -0.104 - deep), paint[0]);
  const INK = 'rgba(16,16,22,1)', w = px(0.018);
  for (let i = 0; i < 4; i++) { const e = (i + 1) % 4; wire(hi[i], hi[e], w, INK); wire(lo[i], hi[i], w, INK); }
  // a strap over each shoulder and down to the hip, for whoever's in front of him to see
  const mid = at(0, 0.3, 0);
  if (dot(sub(eye, mid), sub(at(0, 0.3, 1), mid)) <= 0) return;
  const W = `rgba(${Math.round(58 * dim)},${Math.round(62 * dim)},${Math.round(78 * dim)},1)`, sw = px(0.05);
  for (const s of [-1, 1]) { const b = at(s * 0.13, 0.5, 0.05), c = at(s * 0.12, 0.3, 0.13), e = at(s * 0.13, 0.06, 0.08); wire(b, c, sw, W); wire(c, e, sw, W); }
}

function drawChute(ctx, cam, v, now, sink, c) {
  const S = m2t(1), wx = v.mapCenter.x, wy = v.mapCenter.y;
  // ── the three ways it points: along its lines (from you to it), forward, and right ──
  const sy = Math.sin(c.yaw || 0), cy = Math.cos(c.yaw || 0), F0 = [sy, -cy, 0], R0 = [cy, sy, 0];
  const fill = c.fill == null ? 1 : c.fill, down = smooth(c.down || 0);
  let U = chuteUp(c);
  let R = norm(sub(R0, scale(U, dot(R0, U)))), F = cross(R, U);   // right-handed with x east, y south, z up flipped: checked by F0 below
  if (dot(F, F0) < 0 && Math.abs(dot(F, F0)) > 0.02) F = scale(F, -1);
  // the wing's own bank past the lines', about its way forward
  const extra = clamp((c.bank || 0) - (c.side || 0), -0.5, 0.5);
  if (extra) { const cs = Math.cos(extra), sn = Math.sin(extra), U2 = add(scale(U, cs), scale(R, sn)), R2 = add(scale(R, cs), scale(U, -sn)); U = U2; R = R2; }
  const O = [c.x - wx, c.y - wy, c.z];
  const floor = c.floor == null ? -1e9 : c.floor + 0.05 * S;
  // metres in the wing's frame (right, forward, along the lines) -> the window's tiles
  const put = (o, r, f, u) => {
    o[0] = O[0] + (R[0] * r + F[0] * f + U[0] * u) * S; o[1] = O[1] + (R[1] * r + F[1] * f + U[1] * u) * S; o[2] = O[2] + (R[2] * r + F[2] * f + U[2] * u) * S;
    if (o[2] < floor) o[2] = floor + (floor - o[2]) * 0.04;
    return o;
  };
  const at = (r, f, u) => put([0, 0, 0], r, f, u);
  const { tri, quad, px, wire, dim, far } = brush(ctx, cam, v, sink, O);
  const INK = 'rgba(16,16,22,1)', CORD = `rgba(${Math.round(226 * dim)},${Math.round(224 * dim)},${Math.round(214 * dim)},1)`;

  // ── the bag on its way up: the pilot chute, the bridle, the bag, and the lines paying out ──
  if (c.pack != null) {
    const k = clamp(c.pack, 0, 1), hb = mix(0.4, L * 0.92, k), hp = hb + mix(0.3, 2.4, Math.min(1, k * 2));
    const j = Math.sin(now / 41) * 0.12;
    const B = [at(-0.24 + j, 0.14, hb), at(0.24 + j, 0.14, hb), at(0.24 + j, -0.14, hb), at(-0.24 + j, -0.14, hb), at(-0.2 + j, 0.12, hb + 0.4), at(0.2 + j, 0.12, hb + 0.4), at(0.2 + j, -0.12, hb + 0.4), at(-0.2 + j, -0.12, hb + 0.4)];
    const D = [44, 48, 62];
    quad(B[0], B[1], B[5], B[4], D); quad(B[1], B[2], B[6], B[5], D); quad(B[2], B[3], B[7], B[6], D); quad(B[3], B[0], B[4], B[7], D); quad(B[4], B[5], B[6], B[7], D); quad(B[0], B[1], B[2], B[3], D);
    wire(at(j, 0, hb + 0.4), at(-j, 0, hp), px(0.03), CORD);
    // the pilot chute: a small dome
    const N = 8, rr = 0.42, base = [], mid = [], tip = at(-j, 0, hp + 0.34);
    for (let i = 0; i < N; i++) { const a = i / N * 2 * Math.PI; base.push(at(Math.cos(a) * rr - j, Math.sin(a) * rr, hp)); mid.push(at(Math.cos(a) * rr * 0.72 - j, Math.sin(a) * rr * 0.72, hp + 0.24)); }
    for (let i = 0; i < N; i++) { const e = (i + 1) % N, P = i % 2 ? [238, 234, 224] : [232, 92, 38]; quad(base[i], base[e], mid[e], mid[i], P); tri(mid[i], mid[e], tip, P); }
    for (const s of [-1, 1]) wire(at(s * 0.2, 0, 0.1), at(s * 0.16 + j, 0, hb), px(0.02), CORD);
    return;
  }

  // ── the wing ──
  const paint = Array.isArray(c.look) ? c.look : PAINT[(c.look || 0) % PAINT.length];
  const open = smooth(Math.pow(fill, 1.15)), flat = down;
  const spanK = mix(0.14, 1, open) * mix(1, 0.72, flat), chordK = mix(0.62, 1, open), thick = mix(1.9, 1, open) * mix(1, 0.35, flat);
  const flap = (1 - open) * 0.34 + (c.stall ? 0.16 : 0.012) + flat * 0.05;
  const nose = 0.09 - 0.1 * (c.rise || 0);                       // the lines are trimmed to set it nose down
  const wave = (i, j) => Math.sin(now / 57 + i * 1.9 + j * 0.9) * flap;
  for (let i = 0; i < RIBS; i++) {
    const s = i / (RIBS - 1) - 0.5, th = s * ARC * spanK, st = Math.sin(th), ct = Math.cos(th);
    const free = i % 2, tog = clamp(s < 0 ? mix(c.right || 0, c.left || 0, clamp(-s * 3 + 0.35, 0, 1)) : mix(c.left || 0, c.right || 0, clamp(s * 3 + 0.35, 0, 1)), 0, 1);
    const edge = 1 - 0.16 * Math.pow(Math.abs(s) * 2, 4);        // the tips are a little narrower
    for (let j = 0; j < NS; j++) {
      const [xc, t, b] = SEC[j], f = (0.42 - xc) * CHORD * chordK * edge;
      const tail = xc > 0.6 ? (xc - 0.6) / 0.4 : 0, pull = tail * tail * (0.05 + (c.stall ? 0.9 : 0.78) * tog) * open;
      const lift = -f * nose - pull * 0.62 * CHORD * 0.42, w = wave(i, j);
      const ht = L * mix(0.94, 1, open) + lift + t * CHORD * thick + (free ? 0.055 * (1 - tail) * open : 0) + w, hb = L * mix(0.94, 1, open) + lift + b * CHORD * thick - (free ? 0.03 * (1 - tail) : 0) + w * 0.8;
      put(TOP[i][j], st * ht, f - pull * 0.25, ct * ht);
      put(BOT[i][j], st * hb, f - pull * 0.25, ct * hb);
    }
  }
  const DARK = [22, 22, 30];
  for (let i = 0; i < RIBS - 1; i++) {
    const P = paint[STRIPE[i >> 1]], Q = [P[0] * 0.94, P[1] * 0.94, P[2] * 0.94];
    for (let j = 0; j < NS - 1; j++) {
      quad(TOP[i][j], TOP[i + 1][j], TOP[i + 1][j + 1], TOP[i][j + 1], P);
      quad(BOT[i][j], BOT[i + 1][j], BOT[i + 1][j + 1], BOT[i][j + 1], Q, 'under');
    }
    quad(TOP[i][0], TOP[i + 1][0], BOT[i + 1][0], BOT[i][0], DARK);   // the open nose, dark inside
  }
  for (const i of [0, RIBS - 1]) for (let j = 0; j < NS - 1; j++) quad(TOP[i][j], TOP[i][j + 1], BOT[i][j + 1], BOT[i][j], paint[0]);
  // its ink: the outline, and the seams between the cells close to
  const w = px(0.035), near = far < 3;
  for (let i = 0; i < RIBS - 1; i++) { wire(TOP[i][0], TOP[i + 1][0], w, INK); wire(BOT[i][0], BOT[i + 1][0], w * 0.7, INK, 0.8); wire(TOP[i][NS - 1], TOP[i + 1][NS - 1], w, INK); }
  for (const i of [0, RIBS - 1]) for (let j = 0; j < NS - 1; j++) wire(TOP[i][j], TOP[i][j + 1], w, INK);
  if (near) for (let i = 2; i < RIBS - 1; i += 2) for (let j = 0; j < NS - 1; j++) wire(TOP[i][j], TOP[i][j + 1], w * 0.5, INK, 0.55);

  // ── the lines: three rows on every loaded rib, down to a link over each shoulder ──
  if (flat > 0.6) return;
  const lw = px(0.012), la = clamp(1.6 - far * 0.25, 0.25, 0.9);
  const links = [-1, 1].map((s) => [at(s * 0.21, 0.07, 0.62), at(s * 0.21, -0.07, 0.62)]);
  for (let i = 0; i < RIBS; i += 2) {
    const side = i < RIBS / 2 ? 0 : 1;
    wire(BOT[i][1], links[side][0], lw, CORD, la); wire(BOT[i][3], links[side][0], lw, CORD, la); wire(BOT[i][5], links[side][1], lw, CORD, la);
  }
  for (const [s, t] of [[0, c.left || 0], [1, c.right || 0]]) {
    const g = s ? 1 : -1;
    for (const l of links[s]) wire(at(g * 0.17, 0, 0.04), l, px(0.04), INK);
    // the steering line, from the tail down through the riser to the toggle in your hand
    const hand = at(g * 0.3, 0.12, mix(0.42, -0.35, t));
    for (const i of s ? [RIBS - 1, RIBS - 3, RIBS - 5] : [0, 2, 4]) wire(BOT[i][NS - 1], links[s][1], lw, CORD, la);
    wire(links[s][1], hand, lw * 1.6, CORD, la);
    wire(hand, at(g * 0.3, 0.12, mix(0.42, -0.35, t) - 0.1), px(0.035), 'rgba(240,178,40,1)');
  }
  // the slider: the little square that keeps it from opening all at once
  const h = mix(L * 0.9, 0.95, smooth(c.slide == null ? 1 : c.slide)), q = mix(0.75, 0.3, smooth(c.slide == null ? 1 : c.slide));
  quad(at(-q, q * 0.7, h), at(q, q * 0.7, h), at(q, -q * 0.7, h), at(-q, -q * 0.7, h), paint[1], 'under');
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
