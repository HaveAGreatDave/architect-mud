// The skyline past the map window: a tall tower outside the window the server sent is still drawn,
// to its own reach, and a short one isn't (client/shared/skyline-tall.js, windshield.js noteSkyline).
//
// The failure it exists for: the Spire and the other towers dropped out of the sky at 34 tiles, the
// same distance as a corner shop, because the window ends at 36 and nothing past it was known.
//
// It paints a cockpit frame 54 tiles south of the Spire, facing it, with a skyline list naming the
// Spire and a three-storey shop at the same range, and checks what reached the GL pass and the
// canvas. Then frames with no list, to show the list is kept and the reach is honoured.
import { loadWindshield, stubCanvas } from './dom-stub.mjs';
import { skylineFar, SKYLINE_BASE_FAR } from '../../client/shared/skyline-tall.js';

const ws = await loadWindshield();
const out = [];
const host = stubCanvas('__sky', 640, 360);
const glCanvas = stubCanvas('__skygl', 640, 360);
let draws = 0;
const ctx = new Proxy({}, {
  get(o, k) {
    if (k === 'canvas') return { width: 640, height: 360 };
    if (k === 'measureText') return (s) => ({ width: String(s ?? '').length * 20 });
    if (k === 'createLinearGradient' || k === 'createRadialGradient' || k === 'createConicGradient') return () => ({ addColorStop() {} });
    if (k === 'createPattern') return () => null;
    if (k === 'getImageData' || k === 'createImageData') return () => ({ data: new Uint8ClampedArray(64), width: 4, height: 4 });
    if (k in o) return o[k];
    return () => { if (k === 'fill' || k === 'stroke' || k === 'fillRect') draws++; };
  },
  set(o, k, v) { o[k] = v; return true; },
});
host.getContext = () => ctx;

let cells = null, curtain = null;
ws.installGLWorld((c, cam, o) => { cells = c; curtain = o && o.curtain; return { canvas: glCanvas, faces: 0 }; });

const SPIRE = [892, 906, 'asc_spire', 'The Spire', 30, 'west'];
const SHOP = [880, 906, 'shop', null, null, 'south'];
if (!skylineFar('asc_spire', 'The Spire', 30)) out.push('the Spire is not counted as skyline');
if (skylineFar('shop', null, null)) out.push('a three-storey shop is counted as skyline');

const R = 36, N = R * 2 + 1, bare = { kind: 'land', biome: 'badlands', flr: 0 };
const view = (x, y, extra = {}) => ({
  cls: 'prop', height: 0.5, speed: 0.4, map: Array.from({ length: N }, () => Array.from({ length: N }, () => bare)),
  phase: 'cruise', worldBlend: 1, hour: 13, weather: 'clear', wxField: null, resFloor: 1, heading: 0, mapCenter: { x, y }, ...extra,
});

// GLASS 2 on: the tower is a GL cell, with its fade pushed out to its reach.
ws.RENDER_TUNE.gl = 1;
ws.paintWindshield('__sky', view(892, 960, { skyline: [SPIRE, SHOP] }));
const spire = cells && cells.find((it) => it.c.bn === 'The Spire');
if (!spire) out.push('the Spire, 54 tiles out, never reached the GL pass');
else {
  const want = SKYLINE_BASE_FAR - skylineFar('asc_spire', 'The Spire', 30);
  if (spire.jit !== want) out.push(`the Spire's haze offset is ${spire.jit}, not ${want}: it would fade at the ordinary limit`);
  if (spire.gx !== 0 || spire.gy !== -54) out.push(`the Spire was placed at window ${spire.gx},${spire.gy}, not 0,-54`);
}
if (cells && cells.some((it) => it.c.bt === 'shop' && it.c.sky)) out.push('a shop on the skyline list was drawn past the window');

// The Curtain rides the same list ([x, y, 0, …, cur]) and stands 90 tiles out, a building it is not.
ws.paintWindshield('__sky', view(900, 1000, { skyline: [[899, 910, 0, null, null, null, 'ew'], [900, 910, 0, null, null, null, 'ew']] }));
if (!curtain || !curtain.length) out.push('the Curtain, 90 tiles out, never reached the GL pass');
if (cells && cells.some((it) => it.c.cur)) out.push('a Curtain tile was handed to the GL pass as a building');

// The list is kept between frames: a frame that sends none still knows the Spire, and a seat past
// its reach leaves it out. (This was the GLASS 1 canvas control; the GL cells now carry the same proof.)
cells = null; ws.paintWindshield('__sky', view(892, 1040));
const farHas = !!(cells && cells.some((it) => it.c.bn === 'The Spire'));
cells = null; ws.paintWindshield('__sky', view(892, 960));
const nearHas = !!(cells && cells.some((it) => it.c.bn === 'The Spire'));
if (farHas) out.push('the Spire reached the GL pass from 134 tiles out, past its reach');
if (!nearHas) out.push('a frame with no skyline list lost the Spire: the list was not kept');

// ── A ship, by the eye's height ──
// The Echelon went out at 34 tiles whatever your height, and from high up that's open sea in the middle
// of the view. She rides the list in the ninth slot; what's asked is how much of her hull reached the GL
// pass (in `bay`, where drawYacht puts her; anything else in that sink is counted against a frame without her).
const SEA = { kind: 'land', biome: 'water', road: 0, flr: 0 };
let hull = 0;
ws.installGLWorld((c, cam, o) => { hull = (o && o.bay || []).length; return { canvas: glCanvas, faces: 0 }; });
const shipAt = (n, st = {}) => [[900, 1000 - n, 0, null, null, null, null, 0, { heading: 30, ...st }]];
const hullOf = (extra, own = null, r = R) => {
  const n = r * 2 + 1, map = Array.from({ length: n }, (_, y) => Array.from({ length: n }, (_, x) => (own != null && x === r && y === r - own ? { ...SEA, mark: 'yacht', heading: 30 } : SEA)));
  ws.paintWindshield('__sky', view(900, 1000, { map, ...extra }));
  return hull;
};
const HIGH = { height: 1, highZ: 20 }, LOW = { height: 0.1 };
// (`far`: past ECHELON_NEAR, glass/echelon.js, she's drawn without her trim, so a far ship is counted against a far one)
const none = hullOf(HIGH), one = hullOf(HIGH, 10) - none, far = hullOf(HIGH, 20) - none, low0 = hullOf(LOW);
if (!(one > 50 && far > 50)) out.push(`the ship in the window gave ${one} faces near and ${far} far off: the count below means nothing`);
const want = (what, got, n) => { if (got !== n) out.push(`${what}: ${got} faces of her reached the GL pass, not ${n}`); };
want('from 27 tiles up, a ship 33 tiles out in the window', hullOf({ ...HIGH, skyline: shipAt(33) }, 33) - none, far);
want('from 27 tiles up, a ship 60 tiles out on the list', hullOf({ ...HIGH, skyline: shipAt(60) }) - none, far);
want('from 27 tiles up, a ship 150 tiles out on the list', hullOf({ ...HIGH, skyline: shipAt(150) }) - none, far);
want('a ship on the list and in the window', hullOf({ ...HIGH, skyline: shipAt(10) }, 10) - none, one);
want('a ship on the list, in the window a tile on', hullOf({ ...HIGH, skyline: shipAt(11) }, 10) - none, one);
want('a ship 30 tiles out, the window cut to 20', hullOf({ ...HIGH, skyline: shipAt(30) }, null, 20) - none, far);
want('a ship whose passage has taken her from 60 tiles astern to 60 ahead', hullOf({ ...HIGH, skyline: shipAt(-60, { sub: { x: 0, y: -120 } }) }) - none, far);
want('from low down, a ship 60 tiles out', hullOf({ ...LOW, skyline: shipAt(60) }) - low0, 0);
want('the frame after, with no list', hullOf(HIGH) - none, 0);

if (out.length) { console.log('✗ skyline — ' + out.length + ' problem(s):'); for (const m of out) console.log('  ✗ ' + m); process.exit(1); }
console.log('✓ skyline: the Spire draws 54 tiles out and the list is kept; a shop does not; the Curtain draws 90 out; a ship keeps to the reach her viewer\'s height gives her');
