// night-sky-smoke: the night over a lit city (client/game/js/panels/gl/night-sky.js) keeps the order the
// measurements give it, and its sky meets its own horizon. In Node, with no DOM, database or port; writes nothing.
//
//   node scripts/gl/night-sky-smoke.mjs
//
// Fails if:
//   - folding the light sources past the cap loses light (the deck over town went a third as bright once)
//   - an overcast over the city is not brighter overhead than the same overcast over dark country, or than a
//     clear sky over the same city (Kyba 2011: clouds amplify a city's glow), or the country overcast is
//     brighter than a clear natural sky (Jechow 2018: there they darken it)
//   - the sky a fraction of a degree up is more than a code or two from horizonAt, which is what the fog,
//     the far ground and the far sea fade into: that gap is the grey-over-black line at the horizon
//   - fog in the middle of town is not brighter at the horizon than fog over dark country
//   - the GLSL loses a function or a uniform the JS twin has, or the segment table differs between them
import { glowSources, nightParams, hazeBeta, horizonAt, zenithAt, skyAtLin, toLin, toSrgb, litFrac, SEG, NIGHT_SKY_GLSL, MAX_SRC } from '../../client/game/js/panels/gl/night-sky.js';

let fails = 0;
const fail = (m) => { fails++; console.log('  ✗ ' + m); };
const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

// A town of 41 x 41 tiles about the eye, about 15% lit (Coldwater at 01:00 is about 12%), and empty country.
const town = [];
for (let x = -20; x <= 20; x++) for (let y = -20; y <= 20; y++) if (((x * 7 + y * 13) % 7 + 7) % 7 === 0) town.push({ x, y, w: 1 });
const T = glowSources(town, 0, 0), E = glowSources([], 0, 0);
let kept = 0;
for (let i = 0; i < T.n; i++) kept += T.src[i * 4 + 2];
if (T.n > MAX_SRC) fail('glowSources kept ' + T.n + ' blobs, over MAX_SRC ' + MAX_SRC);
if (Math.abs(kept - T.total) > 1e-3 * T.total) fail('glowSources kept ' + kept.toFixed(1) + ' of ' + T.total + ' light: folding lost some');
if (!(litFrac(T.src, T.n, 0, 0, 15) > 0.08)) fail('lit fraction over the middle of a 15%-lit town is ' + litFrac(T.src, T.n, 0, 0, 15).toFixed(3));

const natTop = [5, 6, 14], natHor = [14, 16, 30], deckH = 15.3;
const P = (src, wx, ovc) => nightParams({ src: src.src, n: src.n, ovc, deckH, beta: hazeBeta(wx), natHor });
const ovcTown = zenithAt(P(T, 'overcast', 0.95), natTop), ovcCountry = zenithAt(P(E, 'overcast', 0.95), natTop);
const clrTown = zenithAt(P(T, 'clear', 0), natTop), clrCountry = zenithAt(P(E, 'clear', 0), natTop);
if (!(lum(ovcTown) > lum(ovcCountry) * 3)) fail('overcast zenith over town ' + ovcTown.map(Math.round) + ' not well over the country ' + ovcCountry.map(Math.round));
if (!(lum(ovcTown) > lum(clrTown))) fail('overcast zenith over town ' + ovcTown.map(Math.round) + ' not over the clear one ' + clrTown.map(Math.round));
if (!(lum(ovcCountry) <= lum(clrCountry) + 1)) fail('overcast over dark country ' + ovcCountry.map(Math.round) + ' brighter than a clear natural sky ' + clrCountry.map(Math.round));
// a lit town's light is warm under cloud
if (!(ovcTown[0] > ovcTown[2])) fail('the deck over town is not warm: ' + ovcTown.map(Math.round));

// The sky just over the horizon is the horizon.
for (const [name, p] of [['overcast town', P(T, 'overcast', 0.95)], ['overcast country', P(E, 'overcast', 0.95)], ['clear town', P(T, 'clear', 0)], ['rain town', P(T, 'rain', 0.7)]]) {
  for (const hd of [0, 90, 200]) {
    const a = hd * Math.PI / 180, e = 0.2 * Math.PI / 180;
    const sky = toSrgb(skyAtLin(p, [Math.sin(a) * Math.cos(e), -Math.cos(a) * Math.cos(e), Math.sin(e)], toLin(natHor)));
    const hor = horizonAt(p, hd);
    const gap = Math.max(...sky.map((c, i) => Math.abs(c - hor[i])));
    if (gap > 2.5) fail(name + ' heading ' + hd + ': the sky 0.2° up ' + sky.map(Math.round) + ' is ' + gap.toFixed(1) + ' codes off its horizon ' + hor.map(Math.round));
  }
}
const fogTown = horizonAt(P(T, 'fog', 1), 0), fogCountry = horizonAt(P(E, 'fog', 1), 0);
if (!(lum(fogTown) > lum(fogCountry) * 2)) fail('fog in town ' + fogTown.map(Math.round) + ' does not glow over fog in the country ' + fogCountry.map(Math.round));

// The GLSL twin carries the same pieces.
for (const s of ['nsLitFrac', 'nsDeckAt', 'nsSky', 'uNSrc', 'uNOvc', 'uNDeckH', 'uNBeta', 'uNAirCity', 'uNightK']) if (!NIGHT_SKY_GLSL.includes(s)) fail('NIGHT_SKY_GLSL has no ' + s);
const seg = NIGHT_SKY_GLSL.match(/float SEG\[\d+\] = float\[\]\(([^)]*)\)/);
if (!seg || seg[1].split(',').map(Number).join() !== SEG.join()) fail('the GLSL segment table is not SEG: ' + (seg ? seg[1] : 'missing'));

if (fails) { console.log('night-sky-smoke: ' + fails + ' failure' + (fails > 1 ? 's' : '')); process.exit(1); }
