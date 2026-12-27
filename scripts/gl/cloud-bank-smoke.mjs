// cloud-bank-smoke: the far cloud bank (client/game/js/panels/gl/cloudbank.js) at every hour and in every
// weather, by its numbers. In Node, with no DOM, database or port; writes nothing.
//
//   node scripts/gl/cloud-bank-smoke.mjs
//
// Fails if:
//   - any hour of any weather gives a look with a number in it that isn't finite, is negative or is off the
//     scale the tone curve holds
//   - twelve seconds of the day apart, the light moves far enough to be a step (the light changes hands
//     from the sun to the moon, so this is where a pop would come from)
//   - the light keeps the wrong order: noon under midnight, a sunset no redder than noon, a storm brighter
//     than a clear day, or no light on the clouds just after the sun is down (the afterglow)
//   - a cloud is a black shape after dark: its deepest shade, through the march's tone curve, well under the sky
//     behind it at any hour of a clear or part-cloudy night, or darker than cloudSkyLight says a night cloud is
//   - a weather the sky knows has no row, or a clear sky's row stops showing the bank
//   - the place a walker stands isn't continuous over the wrap, or a noise frequency stops tiling over it
//   - easeLook doesn't end where it's going, or lookGap says two different looks are the same
//   - the near deck's second noise channel stops having the first one's histogram, which is what lets
//     cloudBillow change a cloud's shape and not how much cloud there is
//   - an eye put down a district away is taken for one that flew there (the old clouds hung over it, smeared), or
//     one that flew, or a tab hidden for a minute, is taken for a jump
//   - the bank's pictures are shifted by a texel's own distance again, which tears every cloud's edge
//   - the near deck's drift depends on height within a cloud, or is the wind times the clock, or goes upwind: the
//     first two combed every cloud out into a smooth streak the longer the page was open
import { readFileSync } from 'node:fs';
import { bankLook, easeLook, lookGap, bankPlace, bankJumped, BANK_WX, BANK_GLSL, KM_PER_TILE } from '../../client/game/js/panels/gl/cloudbank.js';
import { cloudSkyLight } from '../../client/game/js/panels/gl/night-sky.js';
import { skyAt } from '../../client/shared/sky-keys.js';

let fails = 0;
const fail = (m) => { fails++; console.log('  ✗ ' + m); };
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const dir = (az, el) => { const a = az * Math.PI / 180, e = el * Math.PI / 180; return [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)]; };

// The sky at an hour off the game's own keyframes, the sun's arc carried on under the horizon as
// windshield.js hands it over, and the moon full and opposite.
const at = (wx, hour) => {
  const t = (hour - 6) / 12, el = Math.sin(t * Math.PI) * 62, sky = skyAt(hour), m = ((hour - 18 + 24) % 24) / 12;
  return bankLook({ wx, top: sky.top, hor: sky.hor, sunCol: sky.sun, sunEl: el, sunDir: dir(90 + t * 180, el),
    moonDir: m <= 1 ? dir(90 + m * 180, Math.sin(m * Math.PI) * 55) : null, moonLit: 1, night: sky.night, city: 0.7, aurora: 0 });
};

const nums = (l) => [l.cover, l.amount, l.tall, l.storm, l.haze, l.cirrus, l.rain, l.rays, ...l.light, ...l.ambTop, ...l.ambLow, ...l.fill, ...l.city, ...l.ice];
for (const wx of [...Object.keys(BANK_WX), 'a weather nobody has written']) {
  for (let h = 0; h < 24; h += 0.25) {
    const l = at(wx, h), bad = nums(l).find((v) => !Number.isFinite(v) || v < 0);
    if (bad !== undefined) { fail(wx + ' at ' + h + ': ' + bad + ' in the look'); break; }
    if (Math.max(...l.light, ...l.ambTop) > 6) { fail(wx + ' at ' + h + ': light ' + l.light.map((v) => v.toFixed(2)) + ' is off the tone curve'); break; }
    if (!l.dir || l.dir.some((v) => !Number.isFinite(v))) { fail(wx + ' at ' + h + ': no direction for the light'); break; }
  }
  // a sunrise is quick but it has no steps in it, and a step is as big over twelve seconds as over an hour
  for (let h = 0; h < 24; h += 1 / 300) {
    const a = at(wx, h), b = at(wx, h + 1 / 300), d = Math.max(...a.light.map((v, i) => Math.abs(v - b.light[i])), ...a.ambTop.map((v, i) => Math.abs(v - b.ambTop[i])));
    if (d > 0.03) { fail(wx + ' at ' + h.toFixed(2) + ': the light steps by ' + d.toFixed(3) + ' in twelve seconds'); break; }
  }
}

const noon = at('clear', 12), dusk = at('clear', 17.7), after = at('clear', 18.3), midnight = at('clear', 0), storm = at('storm', 12);
if (!(lum(noon.light) > lum(midnight.light) * 10)) fail('noon ' + lum(noon.light).toFixed(3) + ' is not well over midnight ' + lum(midnight.light).toFixed(3));
if (!(dusk.light[0] / dusk.light[2] > 1.8 * noon.light[0] / noon.light[2])) fail('a sunset is no redder than noon: ' + dusk.light.map((v) => v.toFixed(2)) + ' beside ' + noon.light.map((v) => v.toFixed(2)));
if (!(lum(after.light) > lum(midnight.light) * 4)) fail('no afterglow: ' + lum(after.light).toFixed(3) + ' on the clouds just after sunset');
if (!(lum(storm.light) < lum(noon.light) * 0.5)) fail('a storm at noon is as bright as a clear day');
if (!(storm.storm > noon.storm * 3)) fail('a storm has no more thunderheads than a clear day');
if (!(BANK_WX.clear.amount === 1)) fail('a clear sky does not show the whole bank');
for (const wx of ['clear', 'cloudy', 'overcast', 'rain', 'storm', 'snow', 'dust', 'ash', 'fog', 'acid_rain', 'ion_storm']) if (!BANK_WX[wx]) fail('no row for ' + wx);

// No black clouds. The deepest shade a lobe can be in (the march's 0.30 of ambLow, no sun, no city) as it lands on
// screen, beside the sky it stands in front of. No moon: that's the night they went black.
const lin = (c) => c.map((v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
const aces = (x) => { x *= 0.72; return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); };
for (const wx of ['clear', 'cloudy']) for (const h of [19.1, 19.5, 20, 23, 0, 3, 4.4, 4.7, 5]) {
  const sky = skyAt(h), l = bankLook({ wx, top: sky.top, hor: sky.hor, sunCol: null, sunEl: -40, sunDir: dir(270, -40), moonDir: null, moonLit: 0, night: sky.night, city: 0, aurora: 0 });
  const shade = lum(l.ambLow.map((v, i) => aces(v * 0.3 + l.fill[i]))), behind = lum(lin(sky.hor.map((v, i) => (v + sky.top[i]) / 2)));
  if (!(shade > behind * 0.8)) fail(wx + ' at ' + h + ': the shaded side of a cloud is ' + shade.toFixed(4) + ' against a sky of ' + behind.toFixed(4) + ', a black shape');
  if (wx === 'clear' && !(shade > 0.98 * lum(cloudSkyLight({ top: sky.top, hor: sky.hor, night: sky.night })))) fail('at ' + h + ' the tone curve ate the light a night cloud should have');
}
if (lum(cloudSkyLight({ top: skyAt(12).top, hor: skyAt(12).hor, night: 0, moon: 1 })) !== 0) fail('the night light is on a cloud at noon');

// The eye over the clouds: one tile east is one tile, wherever the wrap falls.
const near = (d) => d - 9216 * Math.round(d / 9216);
for (let i = 0; i < 400; i++) {
  const sec = 1.79e9 + i * 86400.7, a = bankPlace(900, 900, 0.1, sec), b = bankPlace(901, 900, 0.1, sec), c = bankPlace(900, 900, 0.1, sec + 1);
  if (Math.abs(near(b[0] - a[0]) - KM_PER_TILE) > 1e-6) { fail('a tile east moved the eye ' + near(b[0] - a[0]) + ' km'); break; }
  if (Math.hypot(near(c[0] - a[0]), near(c[1] - a[1])) > 0.05) { fail('the wind jumped at ' + sec); break; }
}

// Put somewhere else, or went there.
for (const [dx, sec, want, what] of [[1.6, 1 / 60, false, 'a jet at 100 tiles a second'], [6, 0.1, false, 'a jet through a dropped frame'], [0, 60, false, 'a tab hidden for a minute'], [0, 1500, false, 'a tab hidden for twenty-five minutes'],
  [40, 1 / 60, true, 'a respawn 40 tiles away'], [-40, 1 / 60, true, 'a respawn 40 tiles west']])
  for (const sec0 of [1.79e9, 1.79e9 + 777777.7]) if (bankJumped(bankPlace(900, 900, 0.1, sec0), bankPlace(900 + dx, 900, 0.1, sec0 + sec), sec) !== want) fail(what + (want ? ' is not' : ' is') + ' taken for a jump');

// Every noise frequency has to be whole over the wrap. The march's, read out of its own source, and the cirrus's.
const src = readFileSync(new URL('../../client/game/js/panels/gl/cloudbank.js', import.meta.url), 'utf8');
const whole = (f) => Math.abs(f * 9216 - Math.round(f * 9216)) < 1e-6;
const lookups = [...src.matchAll(/textureLod\(uN, (?:w|vec3\(\(p\.xy[^)]*\)[^)]*\)) \* (?:vec3\(([\d.]+), ([\d.]+)|([\d.]+))/g)];
if (lookups.length < 3) fail('found ' + lookups.length + ' of the march\'s noise lookups: the scan has gone blind');
for (const m of lookups) for (const f of m.slice(1, 4).filter(Boolean)) if (!whole(+f)) fail('noise frequency ' + f + ' does not tile over the wrap');
if (!/p \* \(50\.0 \/ 9216\.0\)/.test(BANK_GLSL)) fail('the cirrus lost its map\'s size');
const ice = [...src.matchAll(/\bq(?:\.[xy])? \* ([\d.]+)/g)];
if (ice.length < 6 || ice.some((m) => +m[1] % 1)) fail('the cirrus map does not tile: ' + ice.map((m) => m[1]));
if (!whole(50 / 9216) || !whole(50 / 9216 * 0.94) || !whole(50 / 9216 * 0.34)) fail('the cirrus does not tile over the wrap');
for (const s of ['bkRead', 'bkRays', 'bkCirrus', 'uBkA', 'uBmB', 'uBsA', 'uBkIce']) if (!BANK_GLSL.includes(s)) fail('BANK_GLSL has no ' + s);

let l = noon;
for (let i = 0; i < 80; i++) l = easeLook(l, storm, 0.2);
if (lookGap(l, storm) > 1e-3) fail('easeLook never arrives: ' + lookGap(l, storm));
if (!(lookGap(noon, storm) > 0.1) || !(lookGap(noon, dusk) > 0.1)) fail('lookGap cannot tell noon from a storm or a sunset');
if (lookGap(noon, noon) !== 0) fail('a look differs from itself');

// The near deck's two channels, off its own bake.
const vol = readFileSync(new URL('../../client/game/js/panels/gl/cloudvol.js', import.meta.url), 'utf8');
const from = vol.indexOf('let NOISE_DATA'), to = vol.indexOf('export function createCloudVolume');
// The drift: one rate a deck, added up from the wind, and taken away from the place the pattern is read at.
const glsl = vol.replace(/\/\/.*$/gm, ''), slid = (glsl.match(/vec2 slide\(float hf, float mid\) \{\s*return ([^;]+);/) || [])[1];
if (!slid) fail('could not find slide() in cloudvol.js');
else if (!/uDrift/.test(slid) || slid.split(/\+(?![^(]*\))/).some((t) => /uDrift/.test(t) && /\bhf\b/.test(t))) fail('a cloud\'s top drifts at another rate than its base: ' + slid);
if (/uWind\b[^;]*\*\s*uTime|uTime\s*\*[^;]*\buWind/.test(glsl)) fail('the near deck\'s drift is the wind times the clock again');
if (/uOrigin\s*\+\s*(?:slide|uDrift|drift|shear|sh)\b/.test(glsl) || (glsl.match(/uOrigin - (?:slide|uDrift)/g) || []).length < 4) fail('the near deck\'s pattern goes upwind');
if (/bkInv/.test(BANK_GLSL) === false || /texture\(meta/.test(BANK_GLSL)) fail('the bank reads how far to shift off the texel, not the mips');
if (from < 0 || to < from) fail('could not find the near deck\'s noise bake');
else {
  const d = new Function('NOISE_N', vol.slice(from, to) + '; return bakeNoise();')(64), a = new Uint32Array(256), b = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 2) { a[d[i]]++; b[d[i + 1]]++; }
  let ca = 0, cb = 0, worst = 0;
  for (let i = 0; i < 256; i++) { ca += a[i]; cb += b[i]; worst = Math.max(worst, Math.abs(ca - cb) / (d.length / 2)); }
  if (worst > 0.02) fail('the lumps\' histogram is ' + (worst * 100).toFixed(1) + '% off the first channel\'s');
  let same = 0; for (let i = 0; i < d.length; i += 2) if (Math.abs(d[i] - d[i + 1]) < 3) same++;
  if (same > d.length / 2 * 0.3) fail('the lumps are the first channel again');
}

if (fails) { console.log('cloud-bank-smoke: ' + fails + ' failure' + (fails > 1 ? 's' : '')); process.exit(1); }
