// Gate for the light on the mountains (client/game/js/panels/gl/mountain-light.js): the sun's sweep, the fire's shade,
// the ash column's shadow, and the stepper that keeps them up with the sun.
//
// The picture can't say these are wrong, only that they look odd: a shadow on the sunny side, a plain that shades
// itself, a shadow the wrong length. So the sweep is held here to the plain answer, a walk toward the sun from each point.
import { buildMountainGrid, sweepSun, stepMountainLight, heightAt, MT_STEP, MIN_RISE } from '../../client/game/js/panels/gl/mountain-light.js';
import { coneAt, landforms, BAND_Z } from '../../client/shared/wildlands.js';

const fails = [];
const check = (name, ok, detail = '') => { if (!ok) fails.push(`${name}${detail ? ' — ' + detail : ''}`); };
const drain = (job) => { let r; do r = job.next(); while (!r.done); return r.value; };

const forms = landforms().filter((l) => l.peakTiers), l = forms.find((q) => q.kind === 'volcano');
const g = drain(buildMountainGrid(forms, coneAt, BAND_Z));
const at = (x, y, c) => g.data[(Math.round((y - g.y0) / g.step) * g.w + Math.round((x - g.x0) / g.step)) * 4 + c];
check('every texel is a number', g.data.every(Number.isFinite));
check('the grid holds the summit', Math.abs(g.hMax - l.peakTiers * BAND_Z) < 2, `${g.hMax.toFixed(1)} against ${(l.peakTiers * BAND_Z).toFixed(1)}`);

// 1. the sweep against a walk to the sun, all round the compass and at three heights of it
const walk = (x, y, sx, sy, rise) => {
  let top = -8;
  for (let t = MT_STEP; t < 260; t += 0.5) { const z = heightAt(g, x + sx * t, y + sy * t); if (z > 0.05) top = Math.max(top, z - rise * t); }
  return top;
};
let n = 0, wrong = 0;
for (const rise of [MIN_RISE, 0.5, 1]) for (let b = 0; b < 12; b++) {
  const a = b * Math.PI / 6 + 0.1, sx = Math.cos(a), sy = Math.sin(a);
  drain(sweepSun(g, sx, sy, rise, null));
  for (let k = 0; k < 220; k++) {
    // a fixed scatter, clear of the rim the shader fades out over
    const x = g.x0 + 30 + ((k * 73.13) % ((g.w - 1) * g.step - 60)), y = g.y0 + 30 + ((k * 41.77) % ((g.h - 1) * g.step - 60)), z = Math.max(0, heightAt(g, x, y));
    const want = walk(x, y, sx, sy, rise) - z, got = at(x, y, 0) - z;
    // only where the answer is clear: at an edge the two may fall either side of it
    if (Math.abs(want) < 2.5) continue;
    n++; if ((want > 0) !== (got > 0)) wrong++;
  }
}
check('the sweep agrees with a walk to the sun', n > 3000 && wrong / n < 0.015, `${wrong} of ${n} differ`);

// 2. the side a shadow falls on, and that open country throws none
drain(sweepSun(g, 1, 0, 0.4, null));
check('in shade on the side away from the sun', at(l.x - 55, l.y, 0) > 1, at(l.x - 55, l.y, 0).toFixed(1));
check('in the sun on the side toward it', at(l.x + 60, l.y - 30, 0) < 0, at(l.x + 60, l.y - 30, 0).toFixed(1));
check('the plain shades nothing', at(l.x + 60, g.y0 + 30, 0) < -4);

// 3. the fire is seen from the plain before the mountain and hidden behind the range
const range = forms.find((q) => q.kind === 'range');
let hid = 0;
for (let y = range.box.y0; y < range.box.y1 + 30; y += 4) for (let x = range.box.x0; x < range.box.x1; x += 4) if (heightAt(g, x, y) === 0 && y > l.y + 60 && at(x, y, 1) > 1) hid++;
check('the plain in front of the mountain sees the fire', at(l.x + 20, l.y - 80, 1) < 0, at(l.x + 20, l.y - 80, 1).toFixed(1));
check('the country behind the range doesn\'t', hid > 20, `${hid} hidden cells`);

// 4. the column's shadow is on the far side of it from the sun, and never black
const plume = { x: l.x, y: l.y, ux: l.ux, uy: l.uy, z: 17, tall: 70, spread: 6.7 };
for (const [sx, sy] of [[0.8, 0.6], [-0.6, 0.8]]) {
  drain(sweepSun(g, sx, sy, 1, plume));
  let s = 0, m = 0, along = 0;
  for (let k = 0; k < g.w * g.h; k++) { const p = g.data[k * 4 + 2]; m = Math.max(m, p); s += p; along += p * ((g.x0 + (k % g.w) * g.step - l.x) * sx + (g.y0 + ((k / g.w) | 0) * g.step - l.y) * sy); }
  check('the column throws a shadow', m > 0.4 && m <= 1, m.toFixed(2));
  // its own lean moves it too, by at most the bend at the top
  check('and away from the sun', along / s < 0, (along / s).toFixed(1));
}

// 5. the stepper: whole when it says so, still while the sun is, and again when the sun moves
{
  const st = {}, sun = (a, rise) => ({ dir: [Math.cos(a), Math.sin(a)], rise });
  let clock = 0; const o = { forms, coneAt, tier: BAND_Z, plume, ms: 2, now: () => (clock += 1) };
  let r = null, frames = 0;
  while (!r && frames++ < 5000) r = stepMountainLight(st, { ...o, sun: sun(1, 0.5) });
  check('it arrives in slices', !!r && frames > 20, `${frames} frames`);
  const tag = r.tag;
  for (let i = 0; i < 50; i++) r = stepMountainLight(st, { ...o, sun: sun(1, 0.5) });
  check('a still sun sweeps nothing', r.tag === tag);
  const before = Float32Array.from(r.g.data); let half = false;
  for (let i = 0; i < 400 && r.tag === tag; i++) { r = stepMountainLight(st, { ...o, sun: sun(1.3, 0.5) }); if (r.tag === tag && i < 5) half ||= r.g.data.some((z, k) => z !== before[k]); }
  check('a sun that moved is swept for', r.tag === tag + 1);
  check('and never shown half done', !half);
  check('no sun or moon is still an answer', !!stepMountainLight({ g: st.g, tag: 0, at: null }, { ...o, sun: null }));
}

// 6. what one sweep costs, so nobody makes it a stall: it's sliced, but it's the whole of that work
{
  const t0 = process.cpuUsage().user; for (let i = 0; i < 5; i++) drain(sweepSun(g, 0.6 + i * 0.01, 0.8, 0.3, plume));
  const ms = (process.cpuUsage().user - t0) / 5000;
  check('a sweep stays cheap', ms < 60, `${ms.toFixed(1)} ms`);
  if (process.argv.includes('--time')) console.log(`grid ${g.w} by ${g.h}, a sweep ${ms.toFixed(1)} ms`);
}

if (fails.length) { console.error('✗ mountainlight\n  ' + fails.join('\n  ')); process.exit(1); }
console.log(`✓ mountainlight — ${n} points agree with a walk to the sun`);
