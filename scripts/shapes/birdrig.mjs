// The close-up birds: does every one have a pose for everything it can be asked to do, does each pose hold
// together, and does a bird's day run without a jump?
//
// client/shared/bird-moves.js says what a bird is doing and client/game/js/panels/bird-rig.js draws it, and
// the two meet only in clip names. A clip with no pose throws inside the render loop the first time some
// bird somewhere rolls it, which no other gate would see. The picture is the Bird Lab's (tools/modelshop,
// /bird-lab.html) and __birdClose's.
import { CLIPS, MOVES, clipsOf, birdOnGround, birdInAir } from '../../client/shared/bird-moves.js';
import { BIRD_M_PER_TILE, SPECIES } from '../../client/shared/birds.js';
import { RIG_IDS, birdRig, rigRows } from '../../client/game/js/panels/bird-rig.js';
import { packBirds } from '../../client/game/js/panels/gl/birds-hd.js';

const bad = [], REPORT = process.argv.includes('--report');
const fail = (m) => { if (bad.length < 40) bad.push(m); };
const IN_AIR = new Set(['fly', 'glide', 'run', 'land', 'stoop', 'launch', 'flap', 'fold', 'wflap']);
const ON_WATER = new Set(['float', 'wpreen', 'wsleep', 'walert', 'wflap', 'dabble', 'upend', 'drink', 'wtailwag', 'headtoss']);

// ── 1. the two files name the same birds, and every bird is a real one ─────────
for (const sp of Object.keys(MOVES)) if (!RIG_IDS.includes(sp)) fail(`${sp} has habits and no model`);
for (const sp of RIG_IDS) { if (!MOVES[sp]) fail(`${sp} has a model and no habits`); if (!SPECIES[sp]) fail(`${sp} isn't a species in birds.js`); }

// ── 2. every clip: a pose, whole numbers, a sane size, feet on the ground ───────
for (const sp of RIG_IDS) {
  let rig;
  try { rig = birdRig(sp); } catch (e) { fail(`${sp}: ${e.message}`); continue; }
  if (rig.verts > 65535) fail(`${sp}: ${rig.verts} vertices won't fit a 16-bit index`);
  for (const clip of clipsOf(sp)) {
    if (!CLIPS[clip]) { fail(`${sp}: '${clip}' isn't in CLIPS`); continue; }
    const loop = CLIPS[clip].loop;
    for (const u of loop ? [0, 0.2, 0.4, 0.6, 0.8] : [0, 0.15, 0.35, 0.5, 0.65, 0.85, 1]) {
      let P;
      try { P = rig.pose(clip, u); } catch (e) { fail(`${sp} ${clip}: ${e.message}`); break; }
      let lo = Infinity, far = 0;
      for (let i = 0; i < P.pos.length; i += 3) {
        const x = P.pos[i], y = P.pos[i + 1], z = P.pos[i + 2];
        if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z))) { far = Infinity; break; }
        lo = Math.min(lo, z); far = Math.max(far, Math.hypot(x, y, z));
      }
      if (!Number.isFinite(far)) { fail(`${sp} ${clip} at ${u}: a vertex isn't a number`); break; }
      if (far > 1.7) fail(`${sp} ${clip} at ${u}: reaches ${far.toFixed(2)} m from its feet`);
      if (!IN_AIR.has(clip) && !ON_WATER.has(clip) && lo < -0.05) fail(`${sp} ${clip} at ${u}: ${(-lo * 100).toFixed(0)} cm into the ground`);
      if (!IN_AIR.has(clip) && !ON_WATER.has(clip) && lo > 0.03) fail(`${sp} ${clip} at ${u}: ${(lo * 100).toFixed(0)} cm off the ground`);
    }
  }
}

// ── 3. a one-shot is over before its slot is ──────────────────────────────────
for (const sp in MOVES) for (const c of clipsOf(sp)) {
  if (!CLIPS[c].loop && !IN_AIR.has(c) && CLIPS[c].s + 0.55 > MOVES[sp].slot * 0.85) fail(`${sp}: '${c}' runs ${CLIPS[c].s} s, longer than its slot`);
}

// ── 4. half an hour of a flock: no jump in place, no snap in pose, one goose on watch ─
const STEP = 0.1, FROM = 1.79e12;
for (const sp in MOVES) {
  const N = 6, f = { ax: 912, ay: 905, sp }, watch = new Map();
  let vmax = 0, snap = 0, rig = birdRig(sp);
  const out = [0, 0, 0];
  for (const water of MOVES[sp].water ? [false, true] : [false]) for (let i = 0; i < N; i++) {
    let p = null;
    for (let t = 0; t < 900; t += STEP) {
      const b = birdOnGround(f, i, N, FROM + t * 1000, { x: 0, y: 0, water });
      for (const c of [b.a, b.b]) if (!rigRows(rig, c.clip, c.u, out, 0)) fail(`${sp}: asked for '${c.clip}', which has no rows`);
      const W = { [b.a.clip]: 0, [b.b.clip]: 0 };
      W[b.a.clip] += 1 - b.w; W[b.b.clip] += b.w;
      if (!water && (W.sentinel || 0) > 0.5) { const k = Math.round(t / STEP); watch.set(k, (watch.get(k) || 0) + 1); }
      if (p) {
        vmax = Math.max(vmax, Math.hypot(b.x - p.b.x, b.y - p.b.y) * BIRD_M_PER_TILE / STEP);
        for (const c of new Set([...Object.keys(W), ...Object.keys(p.W)])) snap = Math.max(snap, Math.abs((W[c] || 0) - (p.W[c] || 0)));
      }
      p = { b, W };
    }
  }
  if (vmax > 1.2) fail(`${sp}: moves at ${vmax.toFixed(2)} m/s on foot, which is a jump`);
  if (snap > 0.75) fail(`${sp}: a clip changes by ${snap.toFixed(2)} in ${STEP} s, which is a snap`);
  if (sp === 'goose') {
    const most = Math.max(0, ...watch.values()), share = watch.size / (900 / STEP);
    if (most > 2) fail(`${most} geese on watch at once`);
    if (share < 0.4) fail(`a goose is on watch only ${(share * 100).toFixed(0)}% of the time`);
  }
  if (REPORT) console.log(sp.padEnd(10), 'top speed', vmax.toFixed(2), 'm/s, biggest change', snap.toFixed(2));
}

// ── 5. somebody walks up: heads up, then they go; and it's the same twice ──────
{
  const at = (d) => birdOnGround({ ax: 912, ay: 905 }, 1, 6, FROM, { x: 0, y: 0, foot: true, ex: d / BIRD_M_PER_TILE, ey: 0, ev: [-1, 0] });
  const clips = (b) => [b.a.clip, b.b.clip];
  if (!clips(at(5)).some((c) => c === 'sentinel' || c === 'hiss')) fail(`a goose with somebody 5 m off is doing ${clips(at(5))}`);
  const near = at(0.6), far = at(20);
  if (Math.hypot(near.x - 0.6 / BIRD_M_PER_TILE, near.y) * BIRD_M_PER_TILE < 0.9) fail('a goose lets somebody stand on it');
  if (JSON.stringify(far) !== JSON.stringify(at(20))) fail('the same moment asked twice came out different');
}

// ── 6. in the air, and packed for the GPU ─────────────────────────────────────
for (const sp in MOVES) {
  const f = { ax: 900, ay: 900, sp }, recs = [];
  for (const env of [{ beat: 0.2, running: true }, { beat: 0.3, climbing: true, up: 0.5 }, { beat: 0.6 }, { beat: 0.4, sinking: true, low: 0.7 }, { beat: 0, stoop: sp === 'hawk' || sp === 'peregrine' ? 1 : 0 }]) {
    const b = birdInAir(f, 2, FROM + 5000, env);
    recs.push({ sp, x: 1, y: 2, z: 0.5, heading: 0.3, a: 1, hd: { a: b.a, b: b.b, w: b.w, scale: 1 / BIRD_M_PER_TILE, pitch: 0, roll: b.roll } });
  }
  const P = packBirds(recs), row = P.list[0];
  if (!row || row[1] !== recs.length || row[2].some((v) => !Number.isFinite(v))) fail(`${sp}: packing a bird in the air gave a number that isn't one`);
}

if (bad.length) { console.log(`  ✗ birdrig — ${bad.length} problem${bad.length > 1 ? 's' : ''}`); for (const m of bad) console.log('    ' + m); process.exit(1); }
console.log(`  ✓ birdrig — ${RIG_IDS.length} birds, every clip posed, no jumps in a flock's quarter of an hour`);
