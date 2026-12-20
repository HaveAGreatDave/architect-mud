// THE GOO'S MOTION IN THE PIPE (panels/pipe-slide.js): the waves along it, and everything loose in it. Picture only.
//
// THE WAVES are a row of cells fixed to the pipe (WAVE_N of them, WAVE_DZ apart, a ring that runs with you), each a short
// slice of goo with three things it can do: lean (pile up the outer wall of a bend), rise and fall, and go up both walls
// at once (the crown, a slosh's second beat). Each is an under-damped spring tied to its neighbours, so a lean started in
// a bend overshoots, slops back and runs off down the pipe as a wave. A slice ahead of you already leans for the bend
// it's in. `churn` is how worked up a slice is: it makes the chop, the froth and the bubbles. The shader reads the four
// as one texture (pipe-shaders.js waveAt), and `depth` here is the same surface, so a bubble sits on the goo drawn.
//
// THE LOOSE BITS are one pool, drawn as billboards (pipe-shaders.js BIT_VS): drops thrown off the walls that fall back
// and knock a ripple into the goo where they land; bubbles that swell out of churned goo, ride on it in rafts and pop
// into a few fine drops; and in the vat the plume you drag down with you, small bubbles rising slowly and big ones fast,
// each winding as it goes.
import { texture2D } from './gl/core/texture.js';
import { R_PIPE as R, C_LEV, WAVE_N as N, WAVE_DZ as DZ } from './pipe-shaders.js';

export const DROP = 0, FOAM = 1, BUBBLE = 2, SPECK = 3;
const BACK = 3;                       // metres of goo kept behind you
const STEP = 1 / 90;                  // the waves' own step, s
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rnd = (a, b) => a + Math.random() * (b - a);
// mostly small, a few large: what a splash or a froth is made of
const size = (a, b) => a + (b - a) * Math.random() ** 3;

export function createPipeFluid(gl, { max = 420, calm = 1 } = {}) {
  const lean = new Float32Array(N), leanV = new Float32Array(N), lev = new Float32Array(N), levV = new Float32Array(N),
    crown = new Float32Array(N), crownV = new Float32Array(N), churn = new Float32Array(N), data = new Float32Array(N * 4);
  const tex = texture2D(gl, { w: N, h: 1, format: gl.RGBA16F, type: gl.FLOAT, wrap: gl.REPEAT });
  const bits = [], inst = new Float32Array(max * 8);
  const S = { s: 0, j0: -1, slosh: 0, amp: 0.1, roll: 0, heap: 0, rushZ: -9, rushH: 0, T: 0, bob: 0, pitch: 0, foam: 0, plume: 0, acc: 0, uZs: 9 };
  const ix = (j) => ((j % N) + N) % N;
  // a value along the pipe, between two cells (`z` from your eye)
  const at = (A, z) => { const f = (z + S.s) / DZ - 0.5, j = Math.floor(f), k = f - j; return A[ix(j)] * (1 - k) + A[ix(j + 1)] * k; };
  const hump = (z) => { const d = z - S.rushZ; return S.rushH * Math.exp(-d * d * (d > 0 ? 2.4 : 0.16)); };
  // the way down across the tube at z, and how far under the axis the surface is `ax` across it
  const down = (z) => { const a = S.roll + at(lean, z); return [-Math.sin(a), -Math.cos(a)]; };
  const depth = (z, ax) => {
    const w = at(churn, z), t = S.T;
    const chop = (0.006 + 0.022 * w) * (Math.sin(z * 5.1 - t * 6.3 + ax * 3.4) + 0.7 * Math.sin(ax * 8.3 + z * 3.2 + t * 4.6) + 0.5 * Math.sin(z * 9.7 - ax * 6.1 - t * 8.9));
    return C_LEV - hump(z) - S.heap * clamp(z, -1.5, 3) - at(lev, z) + S.bob * Math.exp(-z * z / 1.4) - at(crown, z) * (ax * ax * 2.4 - 0.25) - chop;
  };
  const add = (b) => { if (bits.length < max) bits.push(b); };
  // knock the goo at z: `k` up (or down), and churned
  const kick = (z, k, w = 0.3) => {
    if (z < -BACK || z > N * DZ - BACK - 0.5) return;
    const j = Math.floor((z + S.s) / DZ);
    for (let d = -2; d <= 2; d++) { const i = ix(j + d), g = Math.exp(-d * d * 0.6); levV[i] += k * g; crownV[i] += k * g * 1.6; churn[i] = Math.min(1, churn[i] + w * g); }
  };

  function waves(dt, o) {
    const j0 = Math.floor((S.s - BACK) / DZ);
    // goo coming into view: already leaning for its bend, with a ripple on it
    if (S.j0 < 0 || j0 - S.j0 > N) S.j0 = j0 - N;
    for (let j = S.j0 + N; j < j0 + N; j++) {
      const i = ix(j); lean[i] = o.leanAt((j + 0.5) * DZ - S.s); leanV[i] = 0; crown[i] = crownV[i] = 0;
      lev[i] = 0.015 * Math.sin(j * 0.9) * calm; levV[i] = rnd(-0.08, 0.08) * calm; churn[i] = 0.12;
    }
    S.j0 = j0;
    const c2 = 3.2 / (DZ * DZ);
    for (S.acc = Math.min(S.acc + dt, 0.06); S.acc >= STEP; S.acc -= STEP) {
      for (let n = 0; n < N; n++) {
        const i = ix(j0 + n), a = ix(j0 + Math.max(0, n - 1)), b = ix(j0 + Math.min(N - 1, n + 1)), z = (j0 + n + 0.5) * DZ - S.s;
        // your weight in it: the goo goes up the side you lean to, close round you only
        const me = Math.exp(-z * z / 2.5), want = o.leanAt(z) + o.lat * 0.4 * me;
        leanV[i] += ((want - lean[i]) * 21 - leanV[i] * 1.5 + (lean[a] + lean[b] - 2 * lean[i]) * c2 * 0.5) * STEP;
        levV[i] += (-lev[i] * 9 - levV[i] * 1.3 + (lev[a] + lev[b] - 2 * lev[i]) * c2) * STEP;
        crownV[i] += (-crown[i] * 85 - crownV[i] * 2.2 + (crown[a] + crown[b] - 2 * crown[i]) * c2 * 0.5 + leanV[i] * leanV[i] * 2.2 * calm + o.push * me * 3) * STEP;
        churn[i] += ((Math.abs(leanV[i]) * 0.5 + Math.abs(levV[i]) * 0.9) * calm - churn[i] * 1.1) * STEP;
      }
      for (let i = 0; i < N; i++) {
        lean[i] = clamp(lean[i] + leanV[i] * STEP, -1.1, 1.1); lev[i] = clamp(lev[i] + levV[i] * STEP, -0.14, 0.16);
        crown[i] = clamp(crown[i] + crownV[i] * STEP, -0.1, 0.16); churn[i] = clamp(churn[i], 0, 1);
      }
    }
    // you float on it: most of the swell under your eye lifts you with it, so it's the waves further on that you see
    // rise and fall, and you're tipped by the slope between here and your feet
    S.bob = at(lev, 0) * 0.85; S.slosh = at(lean, 0.6);
    S.pitch += ((at(lev, 1.6) - at(lev, 0)) * 0.5 - S.pitch) * Math.min(1, dt * 8);
    let amp = 0;
    for (let n = 0; n < N; n++) {
      const i = ix(j0 + n), z = (j0 + n + 0.5) * DZ - S.s, x = -Math.tan(clamp(lean[i] - S.slosh, -0.9, 0.9)), l = lev[i] - S.bob * Math.exp(-z * z / 1.4);
      data[i * 4] = x; data[i * 4 + 1] = l; data[i * 4 + 2] = crown[i]; data[i * 4 + 3] = churn[i];
      if (z > -0.5) amp = Math.max(amp, Math.abs(x) * 0.67 + Math.abs(l) + Math.max(0, crown[i]) * 1.2 + 0.06);
    }
    S.amp = Math.min(amp, 0.8) + Math.abs(S.heap) * 3;
  }

  function bitsStep(dt, o) {
    const dn = down(0.8), flow = 1.1 + 0.12 * o.vel;   // the goo runs on a little faster than you
    if (!o.vat && o.foam > 0) {
      // the bubbles: out of wherever it's churned, in rafts
      S.foam += dt * 60 * o.foam;
      for (; S.foam > 1; S.foam--) {
        const z = rnd(0.3, 8), w = at(churn, z);
        if (Math.random() > 0.12 + w) continue;
        const hw = Math.sqrt(R * R - C_LEV * C_LEV) * 0.92, ax = rnd(-hw, hw), n = 1 + Math.floor(Math.random() * (2 + 5 * w));
        for (let i = 0; i < n; i++) add({ k: FOAM, z: z + rnd(-0.12, 0.12) * Math.sqrt(n), x: ax + rnd(-0.09, 0.09) * Math.sqrt(n), y: 0, r: size(0.01, 0.06), t: -rnd(0, 0.3), life: rnd(0.7, 2.6), seed: Math.random() * 6 });
      }
    }
    if (!o.vat && o.eyeIn) {
      // inside a slug: air carried in it, streaming on past you down the pipe
      S.plume += dt * 150;
      for (; S.plume > 1; S.plume--) { const a = Math.random() * 6.283, q = R * 0.85 * Math.sqrt(Math.random()); add({ k: BUBBLE, x: Math.cos(a) * q, y: Math.sin(a) * q, z: rnd(-0.2, 2.4), vx: 0, vy: 0, vz: rnd(1.2, 3), r: size(0.004, 0.026), t: 0, life: 1.1, seed: Math.random() * 6 }); }
    }
    if (o.under) {
      // under the vat's surface: what still comes off you, thinning out
      S.plume += dt * (14 + 120 * Math.exp(-o.inT * 1.6));
      for (; S.plume > 1; S.plume--) add({ k: BUBBLE, x: rnd(-0.34, 0.34), y: rnd(-0.75, -0.3), z: rnd(0.25, 1.9) - o.uZs, vx: 0, vy: 0, vz: rnd(0, 0.5), r: size(0.004, 0.03), t: 0, life: 5, seed: Math.random() * 6 });
    }
    for (const b of bits) {
      b.t += dt;
      if (b.t > b.life) { b.dead = true; if (b.k === FOAM && !o.vat) pop(b); continue; }
      if (b.k === DROP) {
        if (o.vat !== !!b.vat) { b.dead = true; continue; }
        const g = 6.5 * dt;
        if (b.vat) { b.vz += g; b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; if (b.z > 0) b.dead = true; continue; }
        b.vx += dn[0] * g; b.vy += dn[1] * g;
        b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt;
        if (b.z < -0.6 || Math.hypot(b.x, b.y) > R) { b.dead = true; continue; }
        const d = down(b.z);
        if (b.vx * d[0] + b.vy * d[1] > 0 && b.x * d[0] + b.y * d[1] > depth(b.z, b.y * d[0] - b.x * d[1])) {
          b.dead = true;   // back into the goo: a ripple, and now and then a bubble
          if (b.r > 0.008) { kick(b.z, -b.r * 9, b.r * 5); if (Math.random() < 0.3) add({ k: FOAM, z: b.z, x: b.y * d[0] - b.x * d[1], y: 0, r: b.r * 1.3, t: 0, life: rnd(0.4, 1.2), seed: 1 }); }
        }
      } else if (b.k === FOAM) b.z += flow * dt;
      else if (b.k === BUBBLE) {
        if (!o.vat) { if (!o.eyeIn) { b.dead = true; continue; } b.x -= dn[0] * 0.3 * dt; b.y -= dn[1] * 0.3 * dt; b.z += b.vz * dt; if (Math.hypot(b.x, b.y) > R) b.dead = true; continue; }
        // up (-z in the fall's frame) at the speed its size gives it, winding, the plunge's push dying away. z is its
        // depth under the vat's surface
        const up = 0.12 + 1.7 * Math.sqrt(b.r), w = b.t * (9 - 60 * b.r) + b.seed;
        b.vz -= b.vz * Math.min(1, dt * 2.6); b.vx -= b.vx * Math.min(1, dt * 2); b.vy -= b.vy * Math.min(1, dt * 2);
        b.x += (b.vx + Math.cos(w) * 0.06) * dt; b.y += (b.vy + Math.sin(w) * 0.06) * dt; b.z += (b.vz - up) * dt;
        if (b.z < 0.01) b.dead = true;
      }
    }
    let n = 0;
    for (const b of bits) if (!b.dead) bits[n++] = b;
    bits.length = n;
  }
  // a bubble on the goo bursts: a ring of fine drops off its rim
  function pop(b) {
    if (b.r < 0.012 || b.z < 0.2) return;
    const d = down(b.z), l = depth(b.z, b.x), x = d[0] * l - d[1] * b.x, y = d[1] * l + d[0] * b.x;
    for (let i = 0; i < 4; i++) { const a = Math.random() * 6.28, q = Math.cos(a) * 0.5, up = rnd(0.5, 1.1); add({ k: DROP, x, y, z: b.z, vx: -d[0] * up - d[1] * q, vy: -d[1] * up + d[0] * q, vz: 1 + Math.sin(a) * 0.5, r: b.r * rnd(0.1, 0.22), t: 0, life: 1.2, seed: 0 }); }
  }

  return {
    tex, bits, inst,
    get slosh() { return S.slosh; }, get amp() { return S.amp; }, get pitch() { return S.pitch; },
    get churnHere() { return at(churn, 0.8); },
    // whether your eye's under it (the shader asks the same of gooF at uRo)
    get eyeIn() { if (S.rushH < 0.2) return false; const d = down(0); return -R * 0.5 * (Math.sin(S.roll) * d[0] + Math.cos(S.roll) * d[1]) > depth(0, 0); },
    // One frame. `o`: s, T, vel, roll, heap, rushZ, rushH, lat (your lean across), push (you dragging through it), foam
    // (0..1, how much of the surface is in the picture), leanAt(z) (how far the bend leans the goo z metres on), and in
    // the vat: vat, under, inT (seconds since you went in), uZs.
    step(dt, o) {
      S.s = o.s; S.T = o.T; S.roll = o.roll; S.heap = o.heap; S.rushZ = o.rushZ; S.rushH = o.rushH; S.uZs = o.uZs;
      if (!o.vat) {
        if (o.rushH > 0.3) { const j = Math.floor((o.rushZ + o.s) / DZ); for (let d = -4; d < 5; d++) churn[ix(j + d)] = Math.min(1, churn[ix(j + d)] + dt * 4); }
        waves(dt, o);
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, N, 1, gl.RGBA, gl.FLOAT, data);
      }
      bitsStep(dt, o);
    },
    kick,
    // a splash off one wall (`side` -1 or 1 across the tube): sheets of it breaking into drops, over you and back down
    splash(side, k) {
      const d = down(1.2), n = Math.round(46 * k * calm);
      kick(0.9, 0.5 * k * calm, 0.7); kick(2.2, -0.35 * k * calm, 0.5);
      for (let c = 0; c < 5; c++) {
        const z0 = rnd(0.7, 4.2), a0 = rnd(0.75, 1.5) * side, ca = Math.cos(a0), sa = Math.sin(a0), px = d[0] * ca + d[1] * sa, py = d[1] * ca - d[0] * sa;
        const v0 = rnd(1.4, 3), vz0 = rnd(-1.4, 0.8);
        for (let i = 0; i < n / 5; i++) {
          const q = Math.random(), sp = v0 * (0.5 + q), j = () => rnd(-0.35, 0.35);
          add({ k: DROP, x: px * R * 0.84 + j() * 0.2, y: py * R * 0.84 + j() * 0.2, z: z0 + j() * 0.6, vx: -px * sp - d[0] * 1.7 * q + j(), vy: -py * sp - d[1] * 1.7 * q + j(), vz: vz0 + j() * 1.5, r: size(0.003, 0.02), t: 0, life: 1.8, seed: 0 });
        }
      }
    },
    // your feet going into the vat: drops flung up off the crown round you
    crown() {
      for (let i = 0; i < 90 * calm; i++) { const a = Math.random() * 6.283, r = rnd(0.35, 0.6), v = rnd(0.4, 1.5); add({ k: DROP, vat: true, x: Math.cos(a) * r, y: Math.sin(a) * r, z: -0.05, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: -rnd(1.2, 4), r: size(0.004, 0.024), t: 0, life: 1.6, seed: 0 }); }
    },
    // and your head: the air you took down with you, all at once, and the specks that hang in the goo
    plunge() {
      for (let i = 0; i < max * 0.5; i++) {
        const a = Math.random() * 6.283, r = 0.15 + 0.75 * Math.sqrt(Math.random()), v = rnd(0.1, 0.8);
        add({ k: BUBBLE, x: Math.cos(a) * r, y: Math.sin(a) * r, z: rnd(0.3, 4.2), vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: rnd(0.6, 3.2), r: size(0.004, 0.045), t: 0, life: rnd(2.5, 5), seed: Math.random() * 6 });
      }
      for (let i = 0; i < 46; i++) add({ k: SPECK, x: rnd(-1.4, 1.4), y: rnd(-1.4, 1.4), z: rnd(0.4, 5.5), r: rnd(0.002, 0.005), t: 0, life: 60, seed: Math.random() * 6 });
    },
    // the bits as instances, far to near; returns how many. In the vat their z is depth under its surface
    pack(o) {
      const L = [];
      for (const b of bits) {
        if (b.t < 0 || (!o.vat && o.eyeIn !== (b.k === BUBBLE))) continue;   // from inside a slug, only what's in it with you
        let x = b.x, y = b.y, z = b.z, al = 0.98, r = b.r, vx = 0, vy = 0, vz = 0;
        if (b.k === FOAM) {
          const d = down(b.z), hw = Math.sqrt(R * R - C_LEV * C_LEV) - b.r; let ax = clamp(b.x, -hw, hw);
          const l = depth(b.z, ax) - b.r * 0.15;
          x = d[0] * l - d[1] * ax; y = d[1] * l + d[0] * ax;
          const q = Math.hypot(x, y); if (q > R - b.r) { x *= (R - b.r) / q; y *= (R - b.r) / q; }
          r *= Math.min(1, b.t / 0.25) * (1 + 0.05 * Math.sin(b.t * 11 + b.seed)); al = 0.98 * Math.min(1, (b.life - b.t) / 0.05) * o.foam;
          if (b.z < 0.15) continue;
        } else if (b.k === DROP) { vx = b.vx; vy = b.vy; vz = b.vz; if (b.vat) z += o.uZs; if (b.t > b.life - 0.3) r *= (b.life - b.t) / 0.3; }
        else {
          if (o.vat) { if (!o.under || b.z < 0.03) continue; z += o.uZs; } al *= Math.min(1, b.t * 6) * Math.min(1, b.life - b.t);
          if (b.k === SPECK) { x += 0.06 * Math.sin(o.T * 0.5 + b.seed); y += 0.06 * Math.cos(o.T * 0.4 + b.seed * 2); } else r *= 1 + 0.08 * Math.sin(o.T * 9 + b.seed);
        }
        if (z < 0.08 || al <= 0.01 || r <= 0) continue;
        L.push([x, y, z, r, vx, vy, vz, b.k + Math.min(0.99, al)]);
      }
      L.sort((a, b) => b[2] - a[2]);
      for (let i = 0; i < L.length; i++) inst.set(L[i], i * 8);
      return L.length;
    },
    clear() { bits.length = 0; },
    depthAt: depth,
  };
}
