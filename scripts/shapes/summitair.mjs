// Gate for the small life round the mountains: the clouds on the Cinder Range's peaks and the snow off its ridges
// (client/game/js/panels/gl/summit-air.js), and the hot air over the lava (gl/heat-air.js).
//
// What a picture can't say: that a cloud has a summit in it and the volcano hasn't one, that the snow leaves from the rock
// and not from the air, that none of it jumps from one minute to the next, and that the heat stands on the live flows only.
import { buildSummitAir, summitState, capsOf } from '../../client/game/js/panels/gl/summit-air.js';
import { buildHeatAir } from '../../client/game/js/panels/gl/heat-air.js';
import { buildMountainGrid } from '../../client/game/js/panels/gl/mountain-light.js';
import { coneAt, flowAt, landforms, BAND_Z } from '../../client/shared/wildlands.js';

const fails = [];
const check = (name, ok, detail = '') => { if (!ok) fails.push(`${name}${detail ? ' — ' + detail : ''}`); };
const drain = (job) => { let r; do r = job.next(); while (!r.done); return r.value; };

const forms = landforms().filter((l) => l.peakTiers), v = forms.find((q) => q.kind === 'volcano'), range = forms.find((q) => q.kind === 'range');
const g = drain(buildMountainGrid(forms, coneAt, BAND_Z)), A = drain(buildSummitAir(range, coneAt, BAND_Z, g));
const rock = (x, y) => { const c = coneAt(x, y); return c && c.id === range.id ? c.bands * BAND_Z : 0; };

// 1. the peaks and the crests are the range's, and on the rock
check('there are peaks for the clouds', A.peaks.length >= 5, `${A.peaks.length}`);
check('all of them the range\'s, and none over the crater', A.peaks.every((p) => rock(p.x, p.y) > 0 && Math.hypot(p.x - v.x, p.y - v.y) > v.crater * 3));
check('and high', A.peaks.every((p) => p.z > range.peakTiers * BAND_Z * 0.6), A.peaks.map((p) => p.z.toFixed(0)).join(' '));
check('there are crests for the snow', A.crests.length > 80, `${A.crests.length}`);
check('the snow leaves from the rock', A.crests.every((c) => Math.abs(c.z - rock(c.x, c.y)) < 0.01));
check('where there is snow', A.crests.every((c) => c.z > range.peakTiers * BAND_Z * 0.4));
check('the buffer is numbers', A.n * 10 === A.verts.length && A.verts.every(Number.isFinite), `${A.n}`);

// 2. a cloud has its summit in it, whichever way the wind blows, and the thick ones aren't drawn when there's none
const full = { cap: () => 1, plate: () => 1 }, none = { cap: () => 0, plate: () => 0 };
for (let b = 0; b < 8; b++) {
  const wx = Math.cos(b * Math.PI / 4), wy = Math.sin(b * Math.PI / 4), caps = capsOf(A.peaks, full, wx, wy).filter((c) => c[6] > 2);
  check('a cloud for each peak', caps.length === A.peaks.length);
  check('with the summit in it', caps.every((c, i) => {
    const p = A.peaks[i], dx = p.x - c[0], dy = p.y - c[1], a = (dx * wx + dy * wy) / c[4], x = (dy * wx - dx * wy) / c[5];
    return a * a + x * x < 0.2 && p.z > c[2] && p.z < c[2] + c[6];
  }));
}
check('no cloud where there is none', capsOf(A.peaks, none, 1, 0).length === 0);

// 3. it comes and goes without a step, and answers to the wind
let step = 0, up = 0, n = 0;
for (let k = 0; k < 1500; k++) {
  const ms = 1.7e12 + k * 60000, a = summitState({ ms, kph: 18, hour: (k / 60) % 24 }), b = summitState({ ms: ms + 10000, kph: 18, hour: (k / 60 + 1 / 360) % 24 });
  for (let i = 0; i < A.peaks.length; i++) { step = Math.max(step, Math.abs(a.cap(i) - b.cap(i))); n++; if (a.cap(i) > 0.2) up++; }
}
check('a cloud never jumps', step < 0.03, step.toFixed(3));
check('some peaks have one and some don\'t', up / n > 0.2 && up / n < 0.75, (up / n).toFixed(2));
const blow = (kph, weather) => summitState({ ms: 0, kph, weather }).blow;
check('a still day blows no snow, and a windier one more', blow(5) === 0 && blow(15) > 0.1 && blow(25) > blow(15) && blow(60) <= 1);
check('rain keeps it down', blow(25, 'rain') < 0.2 * blow(25) && blow(25, 'snow') >= blow(25));

// 4. the hot air stands on the live flows and in the crater
const H = drain(buildHeatAir(v, coneAt, BAND_Z, flowAt)), at = [];
for (let k = 0; k < H.verts.length; k += 60) at.push([H.verts[k], H.verts[k + 1], H.verts[k + 2], H.verts[k + 8]]);
check('hot air over the lava', at.length > 20 && at.length < 160 && H.verts.every(Number.isFinite), `${at.length}`);
check('all of it on the volcano', at.every(([x, y]) => Math.hypot(x - v.x, y - v.y) <= v.solidRadius + 0.01));
const flow = (x, y) => { const c = coneAt(x, y); return c ? c.flow ?? 99 : 99; };
check('and on a live flow', at.filter((p) => !p[3]).every(([x, y]) => flow(x, y) < 1.05), at.filter((p) => !p[3] && !(flow(p[0], p[1]) < 1.05)).length + ' off it');
check('one of them over the lake', at.filter((p) => p[3]).length === 1);

if (fails.length) { console.error(`✗ summitair:\n  ${[...new Set(fails)].join('\n  ')}`); process.exit(1); }
console.log(`✓ summitair: ${A.peaks.length} peaks, ${A.crests.length} crests, ${at.length} cards of hot air.`);
