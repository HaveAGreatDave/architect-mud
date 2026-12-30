// Rinkside · the puck's physics. A puck nobody has is six ounces of rubber: it slides, flies,
// drops, tumbles and comes off whatever it meets, and what it meets is what's drawn. The posts
// are steel, the net is twine, the goalie is his pads, his blocker, his glove, his chest and his
// stick where the rig has them this instant, and a skater is his shins, his skates and his blade.
//
// ONE STEP, USED TWICE. sim.js flies the real puck with `flyPuck`; shot.js flies a hundred
// imagined ones with it to find a shot that ends the way the server said. They're the same
// function on the same shapes, so what a shot was picked for is what it does. Nothing here
// knows what the outcome is meant to be.
//
// Feet, seconds, z up. A puck is { x, y, z, vx, vy, vz, spin, tilt, tum, ax, inNet, drag }:
// `tilt` is how far it's turned off flat, about the level axis at heading `ax`, and `tum` how
// fast it's turning that way.

import { V, clamp, hyp, hyp3 } from './util.js';
import { MID_Y, GLASS_H, BOARD_H, GOAL_X, NET_HALF, NET_DEPTH, NET_H, insideRink } from './geo.js';

export const PUCK_R = 0.15;
const G = 32;
// what the air takes off it, a foot at a time: about a twentieth of its speed over 40 ft
const AIR = 0.0014;
const POST_R = 0.12;
// the longest it goes between looks when there's something near to hit
const LOOK = 0.14;
// slower than this into something is resting against it, not hitting it
const TOUCH = 1.5;

// ── what things are made of ───────────────────────────────────────────────────
// `e` is how much of the speed into it comes back out, `mu` how much of the speed along it is
// scrubbed, `sc` how far off true it can come (radians): a pad's face is flat and hard, a chest
// is a man in foam, and a skate can send it anywhere.
const MADE = {
  pad: { e: 0.4, mu: 0.18, sc: 0.13 }, blocker: { e: 0.46, mu: 0.12, sc: 0.12 }, glove: { e: 0.16, mu: 0.5, sc: 0.3 },
  chest: { e: 0.1, mu: 0.4, sc: 0.3 }, arm: { e: 0.2, mu: 0.3, sc: 0.35 }, mask: { e: 0.34, mu: 0.15, sc: 0.35 },
  thigh: { e: 0.14, mu: 0.35, sc: 0.3 }, paddle: { e: 0.34, mu: 0.15, sc: 0.22 }, skate: { e: 0.42, mu: 0.15, sc: 0.35 },
  leg: { e: 0.26, mu: 0.25, sc: 0.3 }, body: { e: 0.12, mu: 0.4, sc: 0.3 }, head: { e: 0.3, mu: 0.2, sc: 0.35 },
  blade: { e: 0.3, mu: 0.2, sc: 0.22 }, post: { e: 0.66, mu: 0.06, sc: 0.02 }, bar: { e: 0.66, mu: 0.06, sc: 0.02 },
};

// ── the shapes ────────────────────────────────────────────────────────────────
// A man is a list of parts: capsules (two ends and a radius) and boxes (a centre, three axes
// and three half-sizes), written out of his rig's joints into a flat array, twelve numbers a
// part, so a pose is cheap to keep and two of them can be blended between steps.
const PN = 12;
const cap = (n, cls, r) => ({ n, cls, r, box: null });
export const GOALIE_PARTS = [
  { n: 'padL', cls: 'pad', r: 0, box: [0.47, 0, 0.24] }, { n: 'padR', cls: 'pad', r: 0, box: [0.47, 0, 0.24] },
  { n: 'blocker', cls: 'blocker', r: 0, box: [0.4, 0.6, 0.14] }, cap('glove', 'glove', 0.56),
  cap('chestL', 'chest', 0.6), cap('chestR', 'chest', 0.6), cap('mask', 'mask', 0.5),
  cap('armL', 'arm', 0.36), cap('foreL', 'arm', 0.3), cap('armR', 'arm', 0.36), cap('foreR', 'arm', 0.3),
  cap('thighL', 'thigh', 0.46), cap('thighR', 'thigh', 0.46), cap('paddle', 'paddle', 0.15), cap('gblade', 'paddle', 0.18),
  cap('skateL', 'skate', 0.2), cap('skateR', 'skate', 0.2), cap('hips', 'thigh', 0.55),
];
export const SKATER_PARTS = [
  cap('shinL', 'leg', 0.32), cap('shinR', 'leg', 0.32), cap('legL', 'leg', 0.42), cap('legR', 'leg', 0.42),
  cap('skateL', 'skate', 0.2), cap('skateR', 'skate', 0.2), cap('torso', 'body', 0.74), cap('head', 'head', 0.42), cap('blade', 'blade', 0.13),
];
const put = (o, i, a, b) => { const k = i * PN; o[k] = a[0]; o[k + 1] = a[1]; o[k + 2] = a[2]; o[k + 3] = b[0]; o[k + 4] = b[1]; o[k + 5] = b[2]; };
const putBox = (o, i, c, ax, ay, az) => { const k = i * PN; for (let j = 0; j < 3; j++) { o[k + j] = c[j]; o[k + 3 + j] = ax[j]; o[k + 6 + j] = ay[j]; o[k + 9 + j] = az[j]; } };
const ortho = (s, u) => V.norm(V.sub(s, V.mul(u, V.dot(s, u))));

// The goalie's gear off his joints, where gl/arena-mesh.js `buildBody` draws it. The pads' own
// length goes in the array with them (it changes with the pose: the shin is solved, not fixed).
export function goalieParts(J, out = new Float64Array(GOALIE_PARTS.length * PN + 2)) {
  const U = V.norm(V.sub(J[2], J[0])), Sh = ortho(V.sub(J[10], J[13]), U), Ss = ortho(V.sub(J[4], J[7]), U), F = V.cross(Ss, U);
  for (const [i, kn, an] of [[0, 11, 12], [1, 14, 15]]) {
    const top = V.add(J[kn], [0, 0, 0.42]), bot = V.add(J[an], [0, 0, -0.22]), d = V.sub(top, bot), ay = V.norm(d);
    let ax = V.sub(Sh, V.mul(ay, V.dot(Sh, ay)));
    ax = V.len(ax) < 0.15 ? V.norm(V.cross(ay, F)) : V.norm(ax);
    let az = V.cross(ax, ay);
    if (V.dot(az, F) < 0) az = V.mul(az, -1);
    putBox(out, i, V.add(V.lerp(top, bot, 0.5), V.mul(az, 0.1)), ax, ay, az);
    out[GOALIE_PARTS.length * PN + i] = V.len(d) / 2;
  }
  const H = J[9], up = V.norm(V.sub(U, V.mul(F, V.dot(U, F))));
  putBox(out, 2, V.add(H, V.mul(F, 0.12)), V.cross(F, up), up, F);
  const pc = V.add(J[6], V.mul(V.norm(V.sub(J[6], J[5])), 0.15));
  put(out, 3, pc, pc);
  const side = V.mul(Ss, 0.46), lo = V.add(J[0], V.mul(U, 0.25)), hi = V.add(J[2], V.mul(U, -0.3));
  put(out, 4, V.add(lo, side), V.add(hi, side)); put(out, 5, V.sub(lo, side), V.sub(hi, side));
  put(out, 6, J[3], J[3]);
  put(out, 7, J[4], J[5]); put(out, 8, J[5], J[6]); put(out, 9, J[7], J[8]); put(out, 10, J[8], J[9]);
  put(out, 11, J[10], J[11]); put(out, 12, J[13], J[14]);
  put(out, 13, J[9], J[19] || J[9]); put(out, 14, J[19] || J[9], J[20] || J[9]);
  put(out, 15, J[12], J[16]); put(out, 16, J[15], J[17]); put(out, 17, J[10], J[13]);
  return out;
}
export function skaterParts(J, out = new Float64Array(SKATER_PARTS.length * PN)) {
  put(out, 0, J[11], J[12]); put(out, 1, J[14], J[15]); put(out, 2, J[10], J[11]); put(out, 3, J[13], J[14]);
  put(out, 4, J[12], J[16]); put(out, 5, J[15], J[17]); put(out, 6, J[0], J[2]); put(out, 7, J[3], J[3]);
  put(out, 8, J[19] || J[12], J[20] || J[12]);
  return out;
}

// ── the net ───────────────────────────────────────────────────────────────────
// The cage as it's drawn (arena-mesh.js `buildNet`): from the posts it flares out a little, comes
// in to a flat back 3.3 ft deep on the ice, and slopes in to under half that at the top. `cage`
// is how far a point is outside it (negative inside), against the plane nearest, with that
// plane's outward normal in CN: depth into the net, out to the side, and up.
const CN = [0, 0, 0];
export function cage(d, yl, z) {
  const k = 1 - 0.55 * clamp(z / NET_H, 0, 1), D = NET_DEPTH * k, m = 1.6 * k;
  const l1 = hyp(0.6, m), a = (-0.6 * d + m * (yl - NET_HALF)) / l1;
  const n2x = 2, n2y = D - m, l2 = hyp(n2x, n2y), b = (n2x * (d - m) + n2y * (yl - NET_HALF - 0.6)) / l2;
  const l3 = 1.0986, c = (d - D) / l3, r = z - NET_H;
  let q = a; CN[0] = -0.6 / l1; CN[1] = m / l1; CN[2] = 0;
  if (b > q) { q = b; CN[0] = n2x / l2; CN[1] = n2y / l2; CN[2] = 0; }
  if (c > q) { q = c; CN[0] = 1 / l3; CN[1] = 0; CN[2] = 0.4538 / l3; }
  if (r > q) { q = r; CN[0] = 0; CN[1] = 0; CN[2] = 1; }
  return q;
}
// The way out of the face nearest (d, yl, z), into CG. (The top sags toward the back, so a puck
// that's landed up there slides off.)
const CG = [0, 0, 0];
function cageOut(d, yl, z) {
  cage(d, yl, z);
  if (CN[2] === 1) { CG[0] = 0.139; CG[1] = 0; CG[2] = 0.99; return; }
  const h = 0.002;
  const gd = cage(d + h, yl, z) - cage(d - h, yl, z), gy = cage(d, yl + h, z) - cage(d, yl - h, z), gz = cage(d, yl, z + h) - cage(d, yl, z - h), l = hyp3(gd, gy, gz) || 1;
  CG[0] = gd / l; CG[1] = gy / l; CG[2] = gz / l;
}
export const NETS = [{ side: 'a', gx: GOAL_X[0], dir: -1 }, { side: 'h', gx: GOAL_X[1], dir: 1 }];

// ── one contact ───────────────────────────────────────────────────────────────
// Off a surface facing `n`, itself moving at `s`: the speed into it comes back by `e`, the speed
// along it is scrubbed by friction, and it comes off a little crooked. A hard one sets it tumbling.
const S0 = [0, 0, 0];
function bounce(p, nx, ny, nz, M, soft, s, dice) {
  const rx = p.vx - s[0], ry = p.vy - s[1], rz = p.vz - s[2], vn = rx * nx + ry * ny + rz * nz;
  if (vn >= 0) return 0;
  const e = M.e * (soft != null ? 1 - 0.75 * soft : 1) * (dice ? 0.8 + 0.4 * dice() : 1);
  const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz, t = hyp3(tx, ty, tz) || 1;
  const keep = Math.max(0, 1 - M.mu * (1 + e) * -vn / t);
  let ox = tx * keep - e * vn * nx, oy = ty * keep - e * vn * ny, oz = tz * keep - e * vn * nz;
  if (dice && M.sc) {
    const l = hyp3(ox, oy, oz), a = (dice() - 0.5) * 2 * M.sc, b = (dice() - 0.5) * 1.4 * M.sc, c = Math.cos(a), q = Math.sin(a);
    const qx = ox * c - oy * q; oy = ox * q + oy * c; ox = qx; oz += b * l;
    // (no faster for being crooked, and never back into what it came off)
    const l2 = hyp3(ox, oy, oz) || 1; ox *= l / l2; oy *= l / l2; oz *= l / l2;
    const back = ox * nx + oy * ny + oz * nz; if (back < 0) { ox -= back * nx; oy -= back * ny; oz -= back * nz; }
  }
  p.vx = ox + s[0]; p.vy = oy + s[1]; p.vz = oz + s[2];
  const jar = Math.min(70, -vn * 0.8);
  p.tum = (p.tum || 0) * 0.4 + ((dice ? dice() : 0.5) - 0.5) * 2 * jar; p.ax = Math.atan2(p.vy, p.vx) + Math.PI / 2;
  return -vn;
}

// the nearest point of a part to the puck, as a distance out from its surface and a normal
const HIT = { d: 0, nx: 0, ny: 0, nz: 0 }, Q = new Float64Array(PN);
function nearPart(D, x, y, z, half) {
  if (!D.box) {
    const ax = Q[0], ay = Q[1], az = Q[2], bx = Q[3] - ax, by = Q[4] - ay, bz = Q[5] - az, l = bx * bx + by * by + bz * bz;
    const t = l > 1e-9 ? clamp(((x - ax) * bx + (y - ay) * by + (z - az) * bz) / l, 0, 1) : 0;
    const dx = x - ax - bx * t, dy = y - ay - by * t, dz = z - az - bz * t, q = hyp3(dx, dy, dz);
    HIT.d = q - D.r;
    if (q > 1e-6) { HIT.nx = dx / q; HIT.ny = dy / q; HIT.nz = dz / q; } else { HIT.nx = 0; HIT.ny = 0; HIT.nz = 1; }
    return HIT;
  }
  const dx = x - Q[0], dy = y - Q[1], dz = z - Q[2], hx = D.box[0], hy = half ?? D.box[1], hz = D.box[2];
  const u = dx * Q[3] + dy * Q[4] + dz * Q[5], v = dx * Q[6] + dy * Q[7] + dz * Q[8], w = dx * Q[9] + dy * Q[10] + dz * Q[11];
  const cu = clamp(u, -hx, hx), cv = clamp(v, -hy, hy), cw = clamp(w, -hz, hz);
  let nu = u - cu, nv = v - cv, nw = w - cw, q = hyp3(nu, nv, nw);
  if (q > 1e-6) { nu /= q; nv /= q; nw /= q; HIT.d = q; }
  else {
    // inside it: out by the nearest face, the front one first (it's a board an inch or three thick)
    const eu = hx - Math.abs(u), ev = hy - Math.abs(v), ew = hz - Math.abs(w);
    nu = nv = nw = 0;
    if (ew <= eu && ew <= ev) { nw = w >= 0 ? 1 : -1; HIT.d = -ew; } else if (eu <= ev) { nu = u >= 0 ? 1 : -1; HIT.d = -eu; } else { nv = v >= 0 ? 1 : -1; HIT.d = -ev; }
  }
  HIT.nx = nu * Q[3] + nv * Q[6] + nw * Q[9]; HIT.ny = nu * Q[4] + nv * Q[7] + nw * Q[10]; HIT.nz = nu * Q[5] + nv * Q[8] + nw * Q[11];
  return HIT;
}

// ── the step ──────────────────────────────────────────────────────────────────
// Everything the puck might meet comes in as E:
//   sets   [{ who, parts, A, B, ox0, oy0, ox1, oy1, x, y, reach, soft }]: a man's parts at the
//          start and the end of the step (offsets move a pose that isn't worked out again)
//   nets   { a: { dx, dy, out }, h: … }, a net off its pegs
//   open   the side whose net a puck can go into (true: either); a puck in at the mouth of one
//          that isn't open is turned back at the line (`guard`), which only play the server
//          never scored can come to
//   dice   how it comes off things · meet(set, part, puck) false to let one by · hit(h) told each contact
//   catches(set) whether that goalie's glove closes on it
const REL = [0, 0, 0];
export function flyPuck(p, dt, E) {
  const sp = hyp3(p.vx, p.vy, p.vz), go = sp * dt;
  // is there anything near enough to look for?
  let net = null, near = false;
  for (const n of NETS) {
    const o = E.nets ? E.nets[n.side] : null;
    if (o && o.out) continue;
    if (Math.abs(p.x - n.gx - (o ? o.dx : 0) - n.dir * 1.6) < 3.2 + go && Math.abs(p.y - MID_Y - (o ? o.dy : 0)) < 4.6 + go && p.z < NET_H + 1.2 + go) { net = n; near = true; }
  }
  const sets = [];
  if (E.sets) for (const s of E.sets) if (hyp(p.x - s.x, p.y - s.y) < s.reach + go) { sets.push(s); near = true; }
  const n = near ? Math.max(1, Math.ceil(go / LOOK)) : 1, h = dt / n;
  for (let i = 0; i < n; i++) {
    const f = (i + 1) / n;
    // the air, the ice, and gravity
    const v = hyp3(p.vx, p.vy, p.vz), drag = 1 - AIR * v * h;
    p.vz -= G * h;
    if (p.z > 0.02) { p.vx *= drag; p.vy *= drag; p.vz *= drag; }
    const x0 = p.x, y0 = p.y, z0 = p.z;
    p.z += p.vz * h;
    if (p.z <= 0) {
      p.z = 0;
      // (landed flat it slaps down and stays; on its edge it hops)
      if (p.vz < -5) { const e = 0.24 + 0.22 * Math.abs(Math.sin(p.tilt || 0)), k = 1 - Math.min(0.12, 0.05 * -p.vz / (hyp(p.vx, p.vy) + 1)); p.vz *= -e; p.vx *= k; p.vy *= k; p.tum = (p.tum || 0) * 0.7; } else p.vz = 0;
    }
    if (p.z === 0) { const k = Math.exp(-(p.inNet ? 3 : p.drag || 0.35) * h); p.vx *= k; p.vy *= k; }
    p.x += p.vx * h; p.y += p.vy * h;
    turn(p, h);
    // the boards, the glass over them, and the netting over that
    const c = insideRink(p.x, p.y, 0.3);
    if (c) {
      const vn = p.vx * c.nx + p.vy * c.ny;
      p.x = c.x; p.y = c.y;
      if (vn < 0) {
        const over = p.z > GLASS_H, e = over ? 0.08 : p.z > BOARD_H ? 0.42 : 0.55;
        const tx = p.vx - vn * c.nx, ty = p.vy - vn * c.ny, t = hyp(tx, ty) || 1, k = Math.max(0, 1 - (over ? 0.6 : 0.09) * (1 + e) * -vn / t);
        p.vx = tx * k - e * vn * c.nx; p.vy = ty * k - e * vn * c.ny;
        if (over) p.vz = Math.min(p.vz, 0);
        if (-vn > 25) { p.tum = (p.tum || 0) + (E.dice ? E.dice() - 0.5 : 0) * vn * 0.6; p.ax = Math.atan2(c.ny, c.nx); }
        if (E.hit) E.hit({ cls: over ? 'netting' : p.z > BOARD_H ? 'glass' : 'boards', who: null, part: null, speed: -vn, x: p.x, y: p.y, z: p.z, nx: c.nx, ny: c.ny, nz: 0 });
      }
    }
    if (net) netStep(p, net, x0, E);
    if (p.inNet) continue;
    for (const s of sets) {
      const L = s.parts, fA = 1 - f, ox = s.ox0 * fA + s.ox1 * f, oy = s.oy0 * fA + s.oy1 * f;
      let best = -1, bd = PUCK_R, bnx = 0, bny = 0, bnz = 0;
      for (let j = 0; j < L.length; j++) {
        const D = L[j], k = j * PN, A = s.A, B = s.B;
        // (a quick look first: is it anywhere near the middle of it?)
        const half = D.box ? (s.half ? (A[L.length * PN + j] || D.box[1]) : D.box[1]) : 0;
        const mx = D.box ? A[k] : (A[k] + A[k + 3]) / 2, my = D.box ? A[k + 1] : (A[k + 1] + A[k + 4]) / 2, mz = D.box ? A[k + 2] : (A[k + 2] + A[k + 5]) / 2;
        const lim = (D.box ? half + 0.6 : D.r + hyp3(A[k + 3] - A[k], A[k + 4] - A[k + 1], A[k + 5] - A[k + 2]) / 2) + 0.6;
        const qx = p.x - ox - mx, qy = p.y - oy - my, qz = p.z - mz;
        if (qx * qx + qy * qy + qz * qz > lim * lim) continue;
        for (let q = 0; q < (D.box ? 12 : 6); q++) Q[q] = A[k + q] * fA + B[k + q] * f;
        nearPart(D, p.x - ox, p.y - oy, p.z + 0.06, half);
        if (HIT.d < bd) { bd = HIT.d; best = j; bnx = HIT.nx; bny = HIT.ny; bnz = HIT.nz; }
      }
      if (best < 0) continue;
      const D = L[best], k = best * PN;
      // how fast that part is moving here
      REL[0] = (s.B[k] - s.A[k] + s.ox1 - s.ox0) / dt; REL[1] = (s.B[k + 1] - s.A[k + 1] + s.oy1 - s.oy0) / dt; REL[2] = (s.B[k + 2] - s.A[k + 2]) / dt;
      const rel = (p.vx - REL[0]) * bnx + (p.vy - REL[1]) * bny + (p.vz - REL[2]) * bnz;
      if (rel >= 0 && bd > -0.02) continue;
      // (a hand on a puck that's barely moving nudges it, it doesn't swat it)
      const s2 = hyp3(REL[0], REL[1], REL[2]), sk = s2 > 30 ? 30 / s2 : 1, R = [REL[0] * sk, REL[1] * sk, REL[2] * sk];
      // The hit itself, on `q` with these dice. (Out of it a little a look, so one caught between a pad
      // and the ice is squeezed out and doesn't jump.)
      const come = (q, dice) => {
        bounce(q, bnx, bny, bnz, MADE[D.cls], s.soft, R, -rel > 4 ? dice : null);
        const out = Math.min(PUCK_R - bd, 0.1); q.x += bnx * out; q.y += bny * out; q.z = Math.max(0, q.z + bnz * out);
      };
      // (`meet` flies the ways it could go from here (shot.js) with `come`, so what it looks at is this
      // very hit: a shin is four inches across, and a hit worked out again a step later came off it
      // thirty degrees away from where the live one went)
      if (-rel > TOUCH && E.meet && !E.meet(s, D, p, come)) continue;
      const w = { cls: D.cls, who: s.who, part: D.n, speed: Math.max(0, -rel), x: p.x, y: p.y, z: p.z, nx: bnx, ny: bny, nz: bnz, caught: false };
      if (D.cls === 'glove' && E.catches && E.catches(s)) { w.caught = true; if (E.hit) E.hit(w); return; }
      come(p, E.dice);
      if (E.hit && -rel > TOUCH) E.hit(w);
    }
  }
}

// how it's turning: end over end in the air at whatever rate it was set going, and on the ice it
// wobbles down flat like a dropped coin
function turn(p, h) {
  if (!p.tilt && !p.tum) return;
  p.tilt = (p.tilt || 0) + (p.tum || 0) * h;
  if (p.z > 0.05) return;
  const flat = Math.round(p.tilt / Math.PI) * Math.PI, off = p.tilt - flat;
  p.tum += (-1500 * off - 16 * p.tum) * h;
  if (Math.abs(off) < 0.02 && Math.abs(p.tum) < 0.6) { p.tilt = 0; p.tum = 0; }
}

function netStep(p, n, x0, E) {
  const o = E.nets ? E.nets[n.side] : null, gx = n.gx + (o ? o.dx : 0), my = MID_Y + (o ? o.dy : 0), dir = n.dir;
  const d = (p.x - gx) * dir, dy = p.y - my, sy = dy < 0 ? -1 : 1, yl = Math.abs(dy);
  if (p.inNet === n.side) {
    // in the net: the twine takes nearly everything off it and it drops to the ice
    const q = cage(d, yl, p.z + 0.06) + PUCK_R;
    if (q > 0) {
      const nx = CN[0] * dir, ny = CN[1] * sy, nz = CN[2], vn = p.vx * nx + p.vy * ny + p.vz * nz;
      p.x -= nx * q; p.y -= ny * q; p.z = Math.max(0, p.z - nz * q);
      if (vn > 0) { p.vx = (p.vx - vn * nx) * 0.75 - 0.1 * vn * nx; p.vy = (p.vy - vn * ny) * 0.75 - 0.1 * vn * ny; p.vz = (p.vz - vn * nz) * 0.75 - 0.1 * vn * nz; if (E.hit && vn > 4) E.hit({ cls: 'net', who: null, part: n.side, speed: vn, x: p.x, y: p.y, z: p.z, nx: -nx, ny: -ny, nz: -nz }); }
    }
    const d2 = (p.x - gx) * dir; if (d2 < 0.2) { p.x = gx + dir * 0.2; if (p.vx * dir < 0) p.vx *= -0.1; }
    return;
  }
  // the iron
  for (let i = 0; i < 3; i++) {
    let px = p.x - gx, py, pz = 0;
    if (i < 2) { if (p.z > NET_H) continue; py = p.y - (my + (i ? 1 : -1) * NET_HALF); } else { py = p.y - clamp(p.y, my - NET_HALF, my + NET_HALF); pz = p.z + 0.06 - NET_H; }
    const q = hyp3(px, py, pz), lim = POST_R + PUCK_R;
    if (q >= lim || q < 1e-6) continue;
    px /= q; py /= q; pz /= q;
    const v = bounce(p, px, py, pz, MADE[i < 2 ? 'post' : 'bar'], null, S0, E.dice);
    p.x += px * (lim - q); p.y += py * (lim - q); p.z = Math.max(0, p.z + pz * (lim - q));
    if (v > 0 && E.hit) E.hit({ cls: i < 2 ? 'post' : 'bar', who: null, part: n.side, speed: v, x: p.x, y: p.y, z: p.z, nx: px, ny: py, nz: pz });
    return;
  }
  if (d < 0 || cage(d, yl, p.z + 0.06) > PUCK_R * 0.6) return;
  // in past the line: through the mouth, or into the outside of the twine
  const d0 = (x0 - gx) * dir;
  const mouth = d0 < PUCK_R && yl < NET_HALF && p.z < NET_H;
  if (mouth) {
    if (E.open === true || E.open === n.side) {
      if (d < PUCK_R) return;                                  // (all of it over the line)
      p.inNet = n.side;
      if (E.hit) E.hit({ cls: 'goal', who: null, part: n.side, speed: hyp3(p.vx, p.vy, p.vz), x: p.x, y: p.y, z: p.z, nx: 0, ny: 0, nz: 0 });
      return;
    }
    // (nearly dead: it's lying on the line, not back out at the blue line)
    p.x = gx - dir * 0.05; if (p.vx * dir > 0) p.vx *= -0.12; p.vy *= 0.4; p.vz *= 0.4;
    if (E.hit) E.hit({ cls: 'guard', who: null, part: n.side, speed: Math.abs(p.vx), x: p.x, y: p.y, z: p.z, nx: -dir, ny: 0, nz: 0 });
    return;
  }
  // On the outside of the twine: it's pushed out of whichever face it's come into, along that
  // face's own slope (every one of them leans in as it goes up), and slides on along it. Twice
  // over for an edge, where being out of one face can still be in the next.
  let vHit = 0, hx = 0, hy = 0, hz = 0;
  for (let i = 0; i < 3; i++) {
    const dd = (p.x - gx) * dir, y1 = p.y - my, s1 = y1 < 0 ? -1 : 1, q = cage(dd, Math.abs(y1), p.z + 0.06);
    if (q > PUCK_R * 0.6) break;
    cageOut(dd, Math.abs(y1), p.z + 0.06);
    const nx = CG[0] * dir, ny = CG[1] * s1, nz = CG[2], out = PUCK_R * 0.6 + 0.002 - q;
    p.x += nx * out; p.y += ny * out; p.z = Math.max(0, p.z + nz * out);
    const vn = p.vx * nx + p.vy * ny + p.vz * nz;
    if (vn >= 0) continue;
    // (a hard one loses a fifth of what it had along it; one lying on it only drags)
    const k = vn < -3 ? 0.8 : 0.985;
    p.vx = (p.vx - vn * nx) * k - 0.14 * vn * nx; p.vy = (p.vy - vn * ny) * k - 0.14 * vn * ny; p.vz = (p.vz - vn * nz) * k - 0.14 * vn * nz;
    if (-vn > vHit) { vHit = -vn; hx = nx; hy = ny; hz = nz; }
  }
  if (vHit > 0 && E.hit) E.hit({ cls: 'mesh', who: null, part: n.side, speed: vHit, x: p.x, y: p.y, z: p.z, nx: hx, ny: hy, nz: hz });
}

export const setOf = (who, parts, A, B, x, y, reach) => ({ who, parts, A, B, ox0: 0, oy0: 0, ox1: 0, oy1: 0, x, y, reach, soft: null, half: parts === GOALIE_PARTS });
export const speedOf = (p) => hyp3(p.vx, p.vy, p.vz);
