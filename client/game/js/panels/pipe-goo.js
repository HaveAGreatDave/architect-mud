// THE PIPE'S GOO (the Collapse): the vat fluid pushing down the pipe's floor and over its lip, as a slow, heavy gel. It
// comes along the bottom of the tube in fat lumps that shove each other forward, swells over the lip's bead when a lump
// arrives, and sags off a few spots on thick threads; a blob hangs, stretches under its own weight, lets go and wobbles
// all the way down. On the floor it lands in a lump and piles up into domed mounds that jiggle when more drops on them,
// spread slowly and merge when they touch.
//
// It's lit like jelly, not drawn as a glow: every surface is two layers, a glossy core (GLOSS) and a see-through liquid
// skin over it (material 44, drawn in the glass pass), so the room's lamps and the vats leave a bright catchlight on the
// skin, the light goes into it, and the core shows through darker at the middle and paler at the rims. Normals are per
// vertex, so a highlight slides over a lump as it moves instead of flicking from facet to facet.
//
// freelook-view.js calls `pipeGooTick(r, now)` every frame a room is walked in GLASS; it hangs the result on the room
// as 'gooExtra' and 'gooGlass' (glass/interiors-near.js draws them with the room's other extras). Picture only: nothing
// is sent.
import { facing } from '../../../shared/room-layout.js';
import { pipeMouthOpen } from './architect-head.js';

const G = 9.8;
const ETA = 120;            // the thread's viscous drag on its blob: lower runs faster
const FEED = 0.32;          // how fast a blob fills from the pipe (mass a second)
const M0 = 0.9;             // a fresh blob's mass
const S0 = 0.015;           // a fresh thread's length, m
// the clone vats' fluid (gl/room-decor.js print vat), so what comes out of the pipe is what the vats hold
// Nickelodeon slime: a hot lime, glossy, just see-through enough to read as jelly
const GREEN = '#8ee82c', DEEP = '#4a9a12', HOT = '#eaffb8', DARK = '#1f4a08', MOTE = '#f4ffd8';
const GEL = 99;             // uv.y that tells gl/interiors.js's liquid this is the gel; uv.x is the layer's density
// the mouth's own sizes (gl/room-decor.js pipe_mouth): its centre is h - 0.75 up, its bore R, the flange's face FZ out
const LIP = { R: 0.55, h: 2.3, len: 2.4, FZ: 0.07 };
const DEPTH = 0.1;          // the stream's depth down the middle of the tube
const SPOTS = [-0.15, -0.05, 0.06, 0.16];
const DRIP_Z = 0.12;        // how far out of the mouth the threads hang, clear of the flange
const GEL_T = 0.055;        // how high a pile of the gel stands at its middle, m
const LIQUID = 44;          // gl/interiors.js: light through a liquid, drawn in the glass pass
const PUSH = 0.16;          // how fast the lumps come along the pipe, m/s

let mesh = null;   // gl/ballpark-mesh.js, loaded once
let INK = null;    // this frame's outline batch: the skin's shapes again, opaque, for the comic ink (gl/interiors.js drawExtra)
const rnd = (a, b) => a + Math.random() * (b - a);

function freshSource(x) {
  return { x, z: DRIP_Z + rnd(-0.008, 0.012), m: M0 * rnd(0.6, 1), s: S0, v: 0, brk: rnd(0.45, 0.9), wait: rnd(0, 4), rec: 0 };
}

function makeState() {
  // it's been dripping a while before anybody comes in: a broad pool under the threads, run together from many drops,
  // and a couple of smaller ones that spread off on their own
  const pool = (x, z, vol, r) => ({ x, z, vol, r, seed: Math.random() * 10, hits: [], jy: 0, jv: 0 });
  return { src: SPOTS.map(freshSource), drops: [], bubbles: [], t: 0,
    puddles: [pool(0.01, DRIP_Z + 0.06, 0.0036, 0.25), pool(0.27, DRIP_Z + 0.25, 0.0005, 0.1), pool(-0.24, DRIP_Z + 0.2, 0.0003, 0.075)] };
}

function land(S, d) {
  const vol = d.m * 0.0006;
  let p = S.puddles.find((P) => Math.hypot(P.x - d.x, P.z - d.z) < P.r + 0.03);
  if (!p) S.puddles.push(p = { x: d.x + rnd(-0.015, 0.015), z: d.z + rnd(-0.015, 0.02), vol: 0, r: 0.012, seed: Math.random() * 10, hits: [], jy: 0, jv: 0 });
  p.vol += vol;
  p.hits.push({ x: d.x - p.x, z: d.z - p.z, t: 0, k: Math.min(1.2, 0.4 + d.m) });
  // the whole pile takes the knock: it squashes down and wide, then jiggles back up
  p.jv -= 1.6 * Math.min(1, 0.3 + d.m);
}

function step(S, dt, lipY) {
  S.t += dt;
  for (const q of S.src) {
    if (q.wait > 0) { q.wait -= dt; q.m += FEED * dt * 0.5; continue; }
    q.m += FEED * dt;
    // the thread's pull on its blob falls as it gets longer and thinner (viscous, Trouton): so it creeps, then sags
    const a = G - (ETA * q.v) / (q.m * Math.max(q.s, 0.01));
    q.v = Math.max(0, q.v + a * dt);
    if (q.rec > 0) { q.rec -= dt; q.s += (S0 - q.s) * Math.min(1, dt * 5); q.v *= 0.8; }   // drawing back up after a break
    else q.s += q.v * dt;
    const bottom = lipY - q.s;
    if (q.s > q.brk || bottom < 0.05) {
      // it pinches at the foot: the blob goes, a bead or two of the thread with it, and the rest draws back to the lip
      S.drops.push({ x: q.x, y: bottom, z: q.z, vy: -q.v, m: q.m, ph: Math.random() * 6, age: 0 });
      if (Math.random() < 0.6) S.drops.push({ x: q.x, y: lipY - q.s * rnd(0.4, 0.7), z: q.z, vy: -q.v * 0.4, m: q.m * rnd(0.08, 0.15), ph: Math.random() * 6, age: 0 });
      q.m = M0 * rnd(0.5, 0.9); q.v = 0; q.rec = 0.9; q.brk = rnd(0.45, 0.9); q.wait = rnd(2, 5.5);
    }
  }
  for (const d of S.drops) {
    d.age += dt;
    d.vy -= G * dt;
    d.y += d.vy * dt;
    if (d.y <= 0.004) { d.dead = true; land(S, d); }
  }
  S.drops = S.drops.filter((d) => !d.dead);
  // piles spread slowly toward the size a mound of their volume makes, and jiggle on a soft spring
  for (const p of S.puddles) {
    p.vol = Math.min(p.vol, 0.004) * (1 - dt * 0.001);
    const want = Math.sqrt(p.vol / (Math.PI * GEL_T * 0.5));
    p.r += (want - p.r) * Math.min(1, dt * 0.18);
    p.jv += (-140 * p.jy - 3.2 * p.jv) * dt;
    p.jy = Math.max(-0.45, Math.min(0.45, p.jy + p.jv * dt));
    for (const h of p.hits) h.t += dt;
    p.hits = p.hits.filter((h) => h.t < 4.5);
    if (p.r > 0.07 && Math.random() < dt * 0.06) {
      const a = Math.random() * 6.283, rr = Math.random() * p.r * 0.5;
      S.bubbles.push({ x: p.x + Math.cos(a) * rr, z: p.z + Math.sin(a) * rr, t: 0, life: rnd(1.5, 3), r: rnd(0.006, 0.014) });
    }
  }
  for (let i = 0; i < S.puddles.length; i++) for (let j = i + 1; j < S.puddles.length; j++) {
    const a = S.puddles[i], b = S.puddles[j];
    if (a.dead || b.dead || Math.hypot(a.x - b.x, a.z - b.z) > (a.r + b.r) * 0.8) continue;
    const w = a.vol / (a.vol + b.vol || 1);
    a.x = a.x * w + b.x * (1 - w); a.z = a.z * w + b.z * (1 - w); a.vol += b.vol; a.r = Math.max(a.r, b.r);
    a.jv += b.jv * (1 - w) - 0.6; b.dead = true;
  }
  S.puddles = S.puddles.filter((p) => !p.dead);
  for (const b of S.bubbles) b.t += dt;
  S.bubbles = S.bubbles.filter((b) => b.t < b.life + 0.3);
}

// the lumps coming along the pipe: broad, slow swells, each pushing the next, and how much one is passing at (x, z)
function lumpAt(x, z, t) {
  const ph = z * 4.2 - t * PUSH * 4.2 + x * 1.5;
  return 0.65 * Math.max(0, Math.sin(ph)) ** 2 + 0.35 * Math.max(0, Math.sin(z * 7.1 - t * PUSH * 7.1 - x * 3.4 + 1.3)) ** 2;
}
// the stream's surface at (x, z): its depth, the lumps, and a meniscus up the walls at its edges
function streamY(x, z, t, C) {
  const floor = C - LIP.R, hw = Math.sqrt(2 * LIP.R * DEPTH - DEPTH * DEPTH), e = Math.min(1, Math.abs(x) / hw);
  return floor + DEPTH * 0.75 + 0.035 * lumpAt(x, z, t) * (1 - e * e) + 0.016 * e ** 6;
}

// A smooth sheet, (NI + 1) by (NJ + 1) points from `P(i, j)` in the pipe's frame: normals per vertex from its
// neighbours, turned toward `ref(i, j)` (also in the pipe's frame). Drawn twice: the glossy core, pulled in along the
// normal by `inset(i, j)`, and the liquid skin on the surface itself.
function sheet(core, skin, W, NI, NJ, P, ref, inset, colCore, colSkin, wrapI = false) {
  const { vtx } = mesh;
  const O = W(0, 0, 0), Wd = (v) => { const p = W(v[0], v[1], v[2]); return [p[0] - O[0], p[1] - O[1], p[2] - O[2]]; };
  const pts = [];
  for (let i = 0; i <= NI; i++) { const row = []; for (let j = 0; j <= NJ; j++) row.push(W(...P(i, j))); pts.push(row); }
  const at = (i, j) => pts[wrapI ? ((i % NI) + NI) % NI : Math.max(0, Math.min(NI, i))][Math.max(0, Math.min(NJ, j))];
  const nor = [];
  for (let i = 0; i <= NI; i++) {
    const row = [];
    for (let j = 0; j <= NJ; j++) {
      const a = at(i + 1, j), b = at(i - 1, j), c = at(i, j + 1), d = at(i, j - 1);
      const u = [a[0] - b[0], a[1] - b[1], a[2] - b[2]], v = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
      let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const R = Wd(ref(i, j)), L = Math.hypot(...n);
      if (L < 1e-12) n = R; else if (n[0] * R[0] + n[1] * R[1] + n[2] * R[2] < 0) n = n.map((x) => -x);
      const l = Math.hypot(...n) || 1;
      row.push(n.map((x) => x / l));
    }
    nor.push(row);
  }
  // each point's core position and colours, worked out once, not once per triangle corner
  const UVC = [1, GEL], UVS = [0.6, GEL], cp = [], cc = [], sc = [];
  for (let i = 0; i <= NI; i++) {
    const r1 = [], r2 = [], r3 = [];
    for (let j = 0; j <= NJ; j++) {
      const p = pts[i][j], n = nor[i][j], k = inset(i, j);
      // shade by which way the surface faces, so a lump reads as a round thing: lit on top, dark where it rolls under
      const up = Math.max(0, Math.min(1, n[1] * 0.5 + 0.5)), sh = 0.28 + 0.9 * up * up, rim = 1 - Math.abs(n[1]);
      r1.push([p[0] - n[0] * k, p[1] - n[1] * k, p[2] - n[2] * k]);
      r2.push(colCore(i, j).map((v) => v * sh));
      r3.push(colSkin(i, j).map((v) => v * (0.55 + 0.35 * up + 0.4 * rim * rim)));
    }
    cp.push(r1); cc.push(r2); sc.push(r3);
  }
  const Q = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
  for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) {
    for (const [a, c] of Q) vtx(skin, cp[i + a][j + c], nor[i + a][j + c], UVC, cc[i + a][j + c], LIQUID);
  }
  // the skin after the core, so the core behind it is already in the depth buffer and shows through
  for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) {
    for (const [a, c] of Q) vtx(skin, pts[i + a][j + c], nor[i + a][j + c], UVS, sc[i + a][j + c], LIQUID);
  }
  if (INK) for (let i = 0; i < NI; i++) for (let j = 0; j < NJ; j++) {
    for (const [a, c] of Q) vtx(INK, pts[i + a][j + c], nor[i + a][j + c], [0, 0], sc[i + a][j + c], mesh.MAT.GLOSS);
  }
}

// mark what was added to `b` since vertex `n0` as the gel, at density `dens` (see GEL)
function gel(b, n0, dens) {
  const S = mesh.STRIDE, d = b.data;
  for (let k = n0; k < b.n; k++) { d[k * S + 6] = dens; d[k * S + 7] = GEL; }
}

// a speck hanging in the gel, drawn solid so it shows through the layers round it, as the vats' motes do
function mote(b, c, r, col) { mesh.ellipsoid(b, c, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [r, r, r], 3, 5, col, mesh.MAT.GLOSS); }

// a blob of the gel: a glossy core inside a see-through skin, with smooth normals (ballpark-mesh ellipsoid)
function blob(core, skin, c, r, colCore, colSkin, rows = 10, cols = 14) {
  const { ellipsoid } = mesh, I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  let n0 = skin.n;
  ellipsoid(skin, c, I, r.map((x) => x * 0.8), rows, cols, colCore, LIQUID); gel(skin, n0, 1);
  n0 = skin.n;
  ellipsoid(skin, c, I, r, rows, cols, colSkin, LIQUID); gel(skin, n0, 0.6);
  if (INK) ellipsoid(INK, c, I, r, rows, cols, colSkin, mesh.MAT.GLOSS);
}

function draw(S, core, skin, W, lipY, C, now, open) {
  const { lin } = mesh;
  const tone = (hex, k) => lin(hex).map((c) => c * k), mixc = (a, c, f) => a.map((x, i) => x + (c[i] - x) * f);
  const glow = (k) => tone(GREEN, k), deepc = lin(DEEP), hot = lin(HOT), speck = tone(MOTE, 1.3);
  const jelly = tone(GREEN, 0.9);
  const lit = (k) => mixc(glow(1), hot, 0.35).map((v) => v * k);   // a core lit from inside, paler than its skin
  const t = now / 1000;
  const hw = Math.sqrt(2 * LIP.R * DEPTH - DEPTH * DEPTH);
  if (open) {
  // THE STREAM down the tube's floor, from deep in the pipe out to the lip, the lumps pushing along it. It dims the
  // further in it goes but never to black: it glows on its own, so the pipe's throat is lit green by what's in it
  const NX = 18, NZ = 64, Z0 = -LIP.len * 0.97;
  const sx = (i) => -hw + 2 * hw * i / NX, sz = (k) => Z0 * (1 - k / NZ);
  const FD = Array.from({ length: NZ + 1 }, (_, k) => Math.max(0.22, (1 - (-sz(k)) / LIP.len) ** 1.3)), fade = (k) => FD[k];
  sheet(core, skin, W, NX, NZ,
    (i, k) => [sx(i), streamY(sx(i), sz(k), t, C), sz(k)],
    () => [0, 1, 0],
    (i, k) => 0.05 * (1 - (Math.abs(sx(i)) / hw) ** 2),
    (i, k) => mixc(deepc, lit(1), (1 - Math.abs(sx(i)) / hw) * 0.8 * lumpAt(sx(i), sz(k), t) + 0.2).map((v) => v * fade(k)),
    (i, k) => jelly.map((v) => v * (0.35 + 0.65 * fade(k))));
  // motes riding along in it, below the surface, coming out of the dark with the lumps
  for (let m = 0; m < 26; m++) {
    const h = Math.sin(m * 91.7) * 43758.5 % 1, x = (Math.abs(h) * 2 - 1) * hw * 0.8;
    const z = Z0 + ((t * PUSH * 0.9 + m * 0.37 + Math.abs(h) * 3) % (-Z0));
    const y = streamY(x, z, t, C) - 0.012 - 0.025 * Math.abs(Math.sin(m * 3.1 + t * 0.4));
    mote(core, W(x, y, z), 0.0035 + 0.003 * Math.abs(Math.sin(m * 7.3)), speck.map((v) => v * Math.max(0.25, (1 + z / LIP.len))));
  }
  // THE CURL over the lip: the stream rolls out over the bead and hangs down the face of the flange, gathering into a
  // fat tongue over each drip spot that the thread is pulled out of, so the threads grow from the curl, not beside it
  const NS = 32, CX = 56, cw = hw, ROLL = 0.85;
  // a soft corner where the roll over the bead turns into the hang, so the gel bends over it instead of kinking
  const sp = (v) => Math.log1p(Math.exp(6 * v)) / 6, HALF = Math.PI / 2;
  const sag = (x) => SPOTS.reduce((m, q) => Math.max(m, Math.exp(-(((x - q) / 0.04) ** 2))), 0);
  const curl = (x, s) => {
    // the sides stay full right out to the wall and only round off in the last few percent, so the flow out is one
    // smooth sheet edge to edge instead of thinning into ragged tips at the corners
    const th = (s / NS) * Math.PI * ROLL, e = Math.min(1, Math.abs(x) / cw) ** 4;
    const y0 = streamY(x, 0, t, C), arrive = lumpAt(x, 0, t) * (1 - e), g = sag(x);
    const fat = (0.024 + 0.03 * arrive) * (1 - e * e) + 0.045 * g;
    const hang = sp(th - HALF) - sp(-HALF), over = HALF - sp(HALF - th) + sp(-HALF);
    const z = (DRIP_Z * (0.75 + 0.25 * g) + 0.02 * arrive) * Math.sin(over) + fat * Math.sin(th) * (1 - 0.6 * g * hang);
    const y = y0 - (y0 - (lipY - 0.012)) * (1 - Math.cos(over)) + fat * Math.cos(th) * 0.6
      - hang * (0.04 + 0.14 * g + 0.03 * arrive) * (1 - e * e) - 0.012 * e * e;
    return [x, y, z];
  };
  sheet(core, skin, W, CX, NS, (i, s) => curl(-cw + 2 * cw * i / CX, s),
    (i, s) => { const th = (s / NS) * Math.PI * ROLL; return [0, Math.cos(th), Math.sin(th)]; },
    (i) => 0.014 * (1 - (2 * i / CX - 1) ** 2), (i) => lit(0.8 + 0.4 * sag(-cw + 2 * cw * i / CX)), () => jelly);
  // the threads: out of the bottom of the curl's tongue, thick where they leave it, thinning and swaying further down
  for (const q of S.src) {
    const rb = 0.04 * Math.cbrt(q.m);
    const root = curl(q.x, NS), top = root[1] - 0.004, len = Math.max(0.01, top - (lipY - q.s));
    // the joint: a swell of gel where the tongue narrows into the thread
    blob(core, skin, W(q.x, root[1] - 0.008, root[2]), [0.05, 0.042, 0.04], lit(1), jelly, 8, 12);
    // the thread: one smooth rope of slime out of the tongue, thick at the top, necking in as it stretches, and
    // swelling into the blob at its foot (a lathe round its own sway, so it reads as one poured piece)
    const st0 = 1 + Math.min(0.6, q.s * 0.5 + q.v * 0.8);
    const rMin = Math.max(0.016, 0.034 / Math.sqrt(Math.max(0.25, q.s / 0.12)));
    const axis = (f) => { const sw = Math.sin(t * 0.6 + q.x * 40 + f * 2) * 0.008 * f * f * (q.s / 0.6);
      return [q.x + sw, top - (len + rb * 0.7) * f, root[2] + (q.z - root[2]) * f + sw * 0.5]; };
    const rad = (f) => { const k = Math.max(0, (f - 0.55) / 0.45);
      return rMin + (0.048 - rMin) * Math.exp(-f * 3.5) + (rb / Math.sqrt(st0) - rMin) * k * k * (3 - 2 * k); };
    const NA = 14, NF = 22;
    sheet(core, skin, W, NA, NF, (i, j) => {
      const f = j / NF, a = i / NA * Math.PI * 2, c = axis(f), r0 = rad(f);
      return [c[0] + Math.cos(a) * r0, c[1], c[2] + Math.sin(a) * r0];
    }, (i, j) => { const a = i / NA * Math.PI * 2; return [Math.cos(a), 0, Math.sin(a)]; },
    (i, j) => rad(j / NF) * 0.3, (i, j) => lit(1.05 - (j / NF) * 0.2), () => jelly, true);
    // the blob, sagging as it stretches and quivering slowly on the end of its thread, a speck or two caught in it
    const st = 1 + Math.min(0.6, q.s * 0.5 + q.v * 0.8), wob = 1 + 0.06 * Math.sin(t * 4.5 + q.x * 30);
    const cy = lipY - q.s - rb * 0.7;
    blob(core, skin, W(q.x, cy, q.z), [rb / Math.sqrt(st) * wob, rb * st / wob, rb / Math.sqrt(st) * wob], lit(1.05), jelly, 12, 16);
    mote(core, W(q.x + rb * 0.25 * Math.sin(t + q.x * 9), cy + rb * 0.2, q.z), 0.003, speck);
  }
  // falling blobs: let go long, then wobbling between tall and squat all the way down, the wobble dying away
  for (const d of S.drops) {
    const r = 0.036 * Math.cbrt(d.m), w = 0.4 * Math.exp(-d.age * 1.2) * Math.sin(d.age * 13 + d.ph);
    const st = (1 + w) * (1 + Math.min(0.25, -d.vy * 0.03));
    blob(core, skin, W(d.x, d.y, d.z), [r / Math.sqrt(st), r * st, r / Math.sqrt(st)], lit(1.05), jelly, 9, 12);
  }
  }
  // piles: domed mounds standing up off the floor, a lump where each blob came down sinking slowly back in, the whole
  // pile jiggling on its spring (squashed down and wide, then up and narrow); deepest and brightest at the middle
  for (const p of S.puddles) {
    const n = 40, RN = 8, top = Math.max(0.018, Math.min(GEL_T, p.vol / (Math.PI * p.r * p.r * 0.5 + 1e-6))) * (1 + p.jy + 0.06 * Math.sin(t * 2.3 + p.seed)), spread = 1 - p.jy * 0.35;
    const lump = (x, z) => p.hits.reduce((m, h) => {
      const k = Math.max(0, 1 - h.t / 4.5), d2 = ((x - h.x) ** 2 + (z - h.z) ** 2) / 0.0012;
      return m + 0.016 * h.k * k * k * Math.exp(-d2) * (1 + 0.3 * Math.sin(h.t * 7) * k);
    }, 0);
    const P = (i, j) => {
      const a = i / n * Math.PI * 2, f = j / RN, wob = 1 + 0.1 * Math.sin(a * 3 + p.seed) + 0.05 * Math.sin(a * 5 + p.seed * 2 + t * 0.15) + 0.03 * Math.sin(a * 9 + p.seed * 3);
      const x = Math.cos(a) * p.r * wob * f * spread, z = Math.sin(a) * p.r * wob * f * spread;
      const quiv = 0.004 * f * (1 - f) * 4 * Math.sin(a * 4 + t * 3.1 + p.seed) * Math.sin(f * 5 - t * 2.2);
      return [p.x + x, 0.002 + top * Math.sqrt(Math.max(0, 1 - f ** 2.6)) + lump(x, z) + quiv, p.z + z];
    };
    sheet(core, skin, W, n, RN, P, () => [0, 1, 0], (i, j) => top * 0.5 * (1 - (j / RN) ** 2),
      (i, j) => mixc(lit(1), deepc, (j / RN) ** 2), () => jelly, true);
    // a few specks settled in it, slowly turning
    for (let m = 0; m < Math.round(p.r * 30); m++) {
      const a = m * 2.4 + p.seed + t * 0.03, rr = p.r * 0.75 * Math.sqrt((m + 0.5) / (p.r * 30));
      mote(core, W(p.x + Math.cos(a) * rr, top * 0.45, p.z + Math.sin(a) * rr), 0.003, speck);
    }
  }
  // bubbles: up through a pile, swell, pop
  for (const g of S.bubbles) {
    if (g.t >= g.life) continue;
    const r = g.r * Math.min(1, g.t / 0.6);
    blob(core, skin, W(g.x, 0.004 + r * 0.5, g.z), [r, r * 0.75, r], hot, jelly, 6, 8);
  }
}

// `r` is the room being walked (its layout r.L, with world(u, v, y)); sets r.gooExtra and r.gooGlass, or clears them
// with no pipe.
export function pipeGooTick(r, now) {
  const pm = r?.L?.placed?.find((p) => p.form === 'pipe_mouth');
  // the pool is on the floor before you come in; the stream and the drip run only while the mouth is open
  if (!pm) { if (r) { r.gooExtra = null; r.gooGlass = null; r.gooSim = null; } return; }
  const open = pipeMouthOpen();
  if (!mesh) { mesh = import('./gl/ballpark-mesh.js').then((m) => { mesh = m; }).catch(() => { mesh = null; }); return; }
  if (mesh instanceof Promise) return;
  const S = r.gooSim || (r.gooSim = makeState());
  const dt = Math.min(0.05, Math.max(0, (now - (S.last || now)) / 1000)); S.last = now;
  const C = Math.max(1.2, (pm.h || LIP.h) - 0.75), lipY = C - LIP.R + 0.01;
  if (open) for (let k = 0; k < 2; k++) step(S, dt / 2, lipY);
  // the piece's own frame (gl/room-kit.js frame): x across, y up, z out of its front, into the room's metres
  const [fu, fv] = facing(pm.turn), su = -fv, sv = fu;
  const W = (x, y, z) => r.L.world(pm.u + su * x + fu * z, pm.v + sv * x + fv * z, y);
  const core = mesh.createBatch(4096), skin = mesh.createBatch(32768);
  INK = mesh.createBatch(16384);
  draw(S, core, skin, W, lipY, C, now, open);
  const ink = INK; INK = null;
  const ver = (r.gooExtra?.ver || 0) + 1;
  r.gooExtra = core.n ? { batch: core, ver, ink, inkW: 1.6 } : null;
  r.gooGlass = skin.n ? { batch: skin, ver, glass: true } : null;
}
