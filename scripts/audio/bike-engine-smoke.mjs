// BIKE ENGINE SMOKE: the hover bikes' recorded engines (client/game/js/panels/bike-engine.js).
//
//   node scripts/audio/bike-engine-smoke.mjs [--wav <dir>]     --wav writes each bike's ride to listen to
//
// WHAT IT GUARDS:
//   • every bike has an engine, its recording has loops in rising order of revs inside the file, and no click where one joins
//   • the revs: a twist of the grip answers inside a fifth of a second, a held road throttle climbs through every gear with
//     a drop at each change and never hunts, shutting it runs down and pops, and BOOST goes past the top and vents once
//   • the loops: at any revs they add to one engine at one pitch, with no step as one hands over to the next
//   • the sound, rendered from the recordings that ship: louder and higher with the grip open, louder again on BOOST,
//     nothing clipped, and silent once it's shut down
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tally, ROOT } from './stub-context.mjs';
import { OfflineContext, installAudioGlobals, wav } from './offline-audio.mjs';
import { momentaryMax } from './loudness-lib.mjs';

const { check, done } = tally('audio:bike-engine');
installAudioGlobals();
const imp = (p) => import(pathToFileURL(join(ROOT, p)).href);
const { FIELD } = await imp('client/shared/field-recordings.js');
const { HOVER_BIKES } = await imp('client/shared/hover-bikes.js');
const { BIKE_ENGINE, bikeKeys, newRevs, stepRevs, loopMix, createBikeEngine, driveBike } = await imp('client/game/js/panels/bike-engine.js');
const { MPEGDecoder } = await import('mpg123-decoder');
const wi = process.argv.indexOf('--wav'), WAV = wi > 0 ? process.argv[wi + 1] : null;

const bufs = new Map();
for (const k of new Set(Object.keys(HOVER_BIKES).flatMap(bikeKeys))) {
  if (!check(`${k} is a recording`, !!FIELD[k])) continue;
  const row = JSON.parse(readFileSync(join(ROOT, 'content/audio_samples', FIELD[k].id + '.json'), 'utf8'));
  const d = new MPEGDecoder(); await d.ready;
  const r = d.decode(new Uint8Array(Buffer.from(row.data, 'base64'))), x = r.channelData[0].slice(0, r.samplesDecoded); d.free();
  bufs.set(k, { x, sampleRate: r.sampleRate, length: x.length, duration: x.length / r.sampleRate, numberOfChannels: 1, getChannelData: () => x });
}

const DT = 1 / 60;
for (const cls of Object.keys(HOVER_BIKES)) {
  const B = BIKE_ENGINE[cls]; if (!check(`${cls} has an engine`, !!B)) continue;
  const f = FIELD[B.rec], b = bufs.get(B.rec);
  // ── the recording ──
  check(`${cls}: at least three loops, lowest first`, f.revs.length >= 3 && f.revs.every((r, i) => !i || r[2] > f.revs[i - 1][2]), JSON.stringify(f.revs.map((r) => r[2])));
  for (const [a, z, hz] of f.revs) {
    const sr = b.sampleRate, i0 = Math.round(a * sr), i1 = Math.round(z * sr);
    check(`${cls} ${hz} Hz: inside the file, padded`, a > 0.05 && z > a + 0.5 && z < b.duration - 0.05, `${a}..${z} of ${b.duration}`);
    let big = 0; for (let i = i0; i < i1; i++) big = Math.max(big, Math.abs(b.x[i + 1] - b.x[i]));
    check(`${cls} ${hz} Hz: no click at the join`, Math.abs(b.x[i0] - b.x[i1 - 1]) <= big, `${Math.abs(b.x[i0] - b.x[i1 - 1]).toFixed(3)} against ${big.toFixed(3)}`);
  }
  // ── the mix ──
  let last = null;
  for (let hz = B.idle; hz <= B.red * 1.12; hz *= 1.01) {
    const m = loopMix(f.revs, hz), p = m.reduce((s, l) => s + l.w * l.w, 0);
    if (!check(`${cls}: one engine's worth at ${hz.toFixed(0)} Hz`, Math.abs(p - 1) < 1e-6 && m.every((l, i) => !l.w || Math.abs(l.rate * f.revs[i][2] - hz) < 0.01))) break;
    if (last && !check(`${cls}: no step at ${hz.toFixed(0)} Hz`, m.every((l, i) => Math.abs(l.w - last[i].w) < 0.25))) break;
    last = m;
  }
  // ── the revs ──
  const run = (R, i, s, each) => { for (let t = 0; t < s; t += DT) { stepRevs(R, typeof i === 'function' ? i(t) : i, DT, B); each?.(R, t); } return R; };
  const R = newRevs(); run(R, { on: true, grip: 0, v: 0 }, 1);
  check(`${cls}: idles at the bottom`, R.rev < 0.01);
  run(R, { on: true, grip: 1, v: 0 }, 0.2); check(`${cls}: a twist answers in a fifth of a second`, R.rev > 0.3, R.rev.toFixed(2));
  run(R, { on: true, grip: 1, v: 0 }, 1); check(`${cls}: revs out standing`, R.rev > 0.9, R.rev.toFixed(2));
  let pops = 0; run(R, { on: true, grip: 0, v: 0 }, 2, (q) => { pops += q.pop; });
  check(`${cls}: shutting it pops, once, and runs down`, pops >= 1 && pops <= B.pops && R.rev < 0.05, `${pops} pops, rev ${R.rev.toFixed(2)}`);
  // pulled away and up to the top speed over 9 s
  const G = newRevs(); let ups = 0, downs = 0, g = 0, drop = 0, top = 0;
  run(G, (t) => ({ on: true, grip: 1, v: Math.min(1, t / 9) }), 12, (q) => { if (q.gear > g) { ups++; top = q.rev; } if (q.gear < g) downs++; g = q.gear; drop = Math.max(drop, top - q.rev); });
  check(`${cls}: up through every gear, never back`, ups === B.gears - 1 && !downs && drop > 0.12, `${ups} up, ${downs} down, drop ${drop.toFixed(2)}`);
  for (const grip of [0, 0.3, 0.6, 1]) for (let v = 0.05; v <= 1; v += 0.05) {
    const H = newRevs(); run(H, { on: true, grip, v }, 3); let changes = 0, was = H.gear;
    run(H, { on: true, grip, v }, 3, (q) => { if (q.gear !== was) { changes++; was = q.gear; } });
    if (!check(`${cls}: holds a gear at ${v.toFixed(2)} of the top, grip ${grip}`, changes === 0, `${changes} changes in 3 s`)) break;
  }
  const N = newRevs(); let hits = 0, vents = 0, max = 0; const ev = (q) => { hits += q.hit ? 1 : 0; vents += q.vent ? 1 : 0; max = Math.max(max, q.rev); };
  run(N, { on: true, grip: 1, v: 1 }, 2); run(N, { on: true, grip: 1, v: 1, boost: true }, 2, ev); run(N, { on: true, grip: 1, v: 1 }, 1, ev);
  check(`${cls}: BOOST goes past the top, hits once and vents once`, max > 1.02 && hits === 1 && vents === 1, `${max.toFixed(2)}, ${hits}, ${vents}`);

  // ── the sound ──
  const SR = 22050, ride = [[1.2, 0, 0, 0], [1.2, 1, 0, 0], [1.6, 0, 0, 0], [3, 1, 1, 0], [1.6, 1, 1, 1], [1.4, 0, 1, 0]];   // [s, grip, moving, boost]
  const len = ride.reduce((s, r) => s + r[0], 0) + 2.4, ctx = new OfflineContext(1, Math.round(len * SR), SR), bus = ctx.createGain(); bus.connect(ctx.destination);
  const E = createBikeEngine(cls, { ctx, bus }, (k) => bufs.get(k)); if (!check(`${cls}: builds`, !!E)) continue;
  const rnd = Math.random; Math.random = () => 0.5;
  let t = 0, v = 0; const at = [];
  for (const [s, grip, mv, boost] of ride) { at.push([t, t + s]); for (const z = t + s; t < z; t += DT) { v = mv ? Math.min(1, v + (grip ? DT / 4.6 : -DT / 6)) : 0; ctx.currentTime = t; driveBike(E, { on: true, grip, v, boost: !!boost, flame: boost ? 1 : 0 }, DT); } }
  for (; t < len; t += DT) { ctx.currentTime = t; driveBike(E, { on: false, grip: 0, v: 0 }, DT); }
  Math.random = rnd; ctx.currentTime = 0;
  const x = (await ctx.startRendering()).getChannelData(0);
  if (WAV) { mkdirSync(WAV, { recursive: true }); writeFileSync(join(WAV, `${cls}.wav`), wav(x, SR)); }
  const cut = (a, z) => x.subarray(Math.round(a * SR), Math.round(z * SR)), L = (a, z) => momentaryMax(cut(a, z), SR);
  const idle = L(0.5, 1.2), rev = L(at[1][0] + 0.5, at[1][1]), pull = L(at[3][0] + 1.5, at[3][1]), gas = L(at[4][0] + 0.3, at[4][1]);
  const peak = x.reduce((m, q) => Math.max(m, Math.abs(q)), 0), tail = cut(len - 0.3, len).reduce((m, q) => Math.max(m, Math.abs(q)), 0);
  console.log(`  ${cls.padEnd(9)} idle ${idle.toFixed(1)}  revved ${rev.toFixed(1)}  pulling ${pull.toFixed(1)}  BOOST ${gas.toFixed(1)} LUFS   peak ${peak.toFixed(2)}  after shut-down ${tail.toFixed(4)}`);
  check(`${cls}: finite`, x.every(Number.isFinite));
  check(`${cls}: revving is 4 to 16 LU over idle`, rev - idle > 4 && rev - idle < 16, `${(rev - idle).toFixed(1)}`);
  check(`${cls}: BOOST is over the pull`, gas > pull + 1.5, `${gas.toFixed(1)} over ${pull.toFixed(1)}`);
  check(`${cls}: nothing clipped`, peak < 0.95, peak.toFixed(2));
  check(`${cls}: silent once it's shut down`, tail < 0.003, tail.toFixed(4));
}
done();
process.exit(0);   // the WASM decoder holds the event loop open
