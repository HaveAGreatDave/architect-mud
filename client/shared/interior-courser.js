// THE CASTELLAN COURSER'S SEAT: a rider on Castellan's tourer, as geometry.
//
// Built as the other bikes' are (interior-hedgehog.js bikeSeatProfile): no cabin, the bike drawn whole from the
// seat and the rider's arms in its mesh (courser.mjs). The mesh has two chrome dials on the fork's top link and a
// walnut plate over the bar clamp. This draws what moves on them: the hands, the numbers and the three keys, in
// Castellan's manner (the Regent's walnut, brass and cream, lettered in its deco roman).
//
//   the left dial    speed, with the charge as a teal arc round its rim
//   the right dial   height, a hundreds hand and a thousands hand, with the hull round its rim
//   the window       between them at the foot: what the bike is doing, and the heading
//
// Pure: no clock, no camera, no DOM. `live` arrives as an argument.
import { TEXTURE, SHINY } from './interior-kit.js';
import { bikeSeatProfile } from './interior-hedgehog.js';
import { readings, driveWord, panelOn, fancyText, TAU } from './interior-hovercar-kit.js';
import { hudTint } from './interior-cockpit-kit.js';

const T = {
  // In the open the sun is on all of this, so the wood and the cream are darker here than in the Regent's cabin.
  wood: [40, 21, 11], woodDk: [26, 14, 8], brass: [150, 118, 56], cream: [92, 85, 68], ink: [30, 28, 26], hand: [116, 20, 26],
  gilt: [236, 214, 158], screen: [6, 14, 13], dim: [40, 70, 66], groove: [58, 62, 62], red: [235, 60, 48], amber: [255, 176, 64],
};
TEXTURE.set(T.wood, 'wood'); TEXTURE.set(T.woodDk, 'wood'); TEXTURE.set(T.brass, 'brushed');
SHINY.set(T.wood, { spec: 0.06, pow: 30 }); SHINY.set(T.brass, { spec: 0.85, pow: 60 }); SHINY.set(T.cream, { spec: 0.08, pow: 40 });
const TEAL = [84, 226, 208], FACE = 'federo';

// Metres about the eye: +x right, +y forward, +z up. The eye sits at EYE in the concept's own metres (x fore, y up
// off the lowest point), which is what the row's seatSlide and seatEye come to: x = -seatSlide x 2.78.
const EYE = { x: 0.086, y: 1.49 }, at = (x, g, y) => [g, x - EYE.x, y - EYE.y];
// The dials (courser.mjs `dials`: x 0.655, y 1.03, g 0.056 either side, tipped back by dialN) and the plate
// (courser.mjs 'switch plate').
const DIAL = { x: 0.655, y: 1.03, g: 0.056, r: 0.0365, n: [-0.6223, 0.7828] };
const PLATE = { x: 0.545, y: 1.026, w: 0.084, up: 0.16 };
const UP = [0, DIAL.n[1], -DIAL.n[0]];   // up the dials' faces
const MAX_KT = 600, VNE_KT = 320;   // VNE_KT is flight-model.js courser.vne; the dial runs on past it for BOOST

function gauges(K, live, own) {
  const R = readings(live), on = R.powered, lit = on ? (panelOn(R) ? 0.75 : 0.3) : 0;
  const line = !on ? T.dim : live.hudTint ? hudTint(live.hudTint) : own;
  const panelAt = (g, d) => K.panel(at(DIAL.x + DIAL.n[0] * d, g, DIAL.y + DIAL.n[1] * d), [1, 0, 0], UP, 'dash', 0.3);
  const r = DIAL.r;
  // A dial: cream face, its rim an arc of light that shortens as `left` runs down, `name` saying what the rim is.
  const face = (g, frac, left, name, unit, value, o) => {
    const Pn = panelAt(g, 0.003);
    Pn.dial(0, 0, r, frac, { bezel: T.groove, face: T.cream, tick: T.ink, needle: T.hand, ...o });
    const tone = left < 0.15 ? T.red : left < 0.35 ? T.amber : line, a0 = Math.PI * 1.25, a1 = a0 - Math.PI * 1.5 * left;
    if (left > 0.004) Pn.annulus(0, 0, r * 1.03, r * 1.14, tone, on ? 0.95 : 0, 0.0052, 24, a1, a0);
    for (const [str, t] of o.marks) fancyText(Pn, str, Math.cos(t) * r * 0.5, Math.sin(t) * r * 0.5, 0.0054, T.ink, lit, 0.0048, FACE, 0.016);
    fancyText(Pn, unit, 0, r * 0.3, 0.0053, T.ink, lit, 0.0048, FACE, 0.012);
    // The number itself in a small window at the foot of the face, and what the rim measures under it.
    Pn.rect(-0.0145, -r * 0.62, 0.0145, -r * 0.32, T.screen, on ? 0.2 : 0, 0.0075);
    if (on) fancyText(Pn, value, 0.0125, -r * 0.47, 0.0085, line, 1, 0.0082, FACE, 0.025, 'r');
    // (its own patch of face, or the height dial's bottom tick runs through the word)
    Pn.rect(-0.011, -r * 0.955, 0.011, -r * 0.64, T.cream, 0, 0.0062);
    fancyText(Pn, name, 0, -r * 0.78, 0.0053, T.ink, lit, 0.0068, FACE, 0.0255);
  };
  const sw = (f) => Math.PI * 1.25 - f * Math.PI * 1.5, clock = (f) => Math.PI / 2 - f * TAU;
  face(-DIAL.g, on ? Math.min(1, R.ias / MAX_KT) : 0, R.fuel, 'CHARGE', 'KT', String(Math.round(R.ias)),
    { ticks: 12, major: 2, red: VNE_KT / MAX_KT, marks: [['100', sw(1 / 6)], ['200', sw(2 / 6)], ['400', sw(4 / 6)], ['500', sw(5 / 6)]] });
  face(DIAL.g, on ? (R.alt % 1000) / 1000 : 0, R.hull, 'HULL', 'FT', String(Math.round(R.alt)),
    { a0: Math.PI / 2, sweep: TAU, ticks: 10, major: 1, frac2: on ? Math.min(1, R.alt / 10000) : 0, needle2: T.ink, marks: [['2', clock(0.2)], ['8', clock(0.8)]] });
  // The window between them, over the top edge of the key plate: FLIGHT, HOVER, ROAD, PIT or LOCK, and the heading.
  const Pw = panelAt(0, 0.007), b = -0.0345;
  Pw.rect(-0.0305, b - 0.0085, 0.0305, b + 0.0085, T.brass, 0.05, 0.001);
  Pw.rect(-0.0292, b - 0.007, 0.0292, b + 0.007, T.screen, on ? 0.25 : 0, 0.002);
  if (!on) return;
  fancyText(Pw, driveWord(R) || 'READY', -0.0275, b, 0.0072, line, 1, 0.003, FACE, 0.034, 'l');
  fancyText(Pw, String(Math.round(((R.hdg % 360) + 360) % 360) % 360).padStart(3, '0'), 0.0275, b, 0.0072, line, 1, 0.003, FACE, 0.018, 'r');
}

// The keys (START, HOVER, BOOST: interior-hedgehog.js keyConsole) on the walnut plate over the bar clamp: cream
// caps in a brass frame, each ringed in its own colour when it's on.
const PL = at(PLATE.x, 0, PLATE.y);
const SKIN = { flush: true, font: FACE, housing: T.woodDk, face: T.wood, cap: T.cream, label: T.gilt, rim: T.brass, glyph: T.ink };
const KEYS = { y: PL[1], z: PL[2], w: PLATE.w, up: PLATE.up, depth: 0.007, skin: SKIN };
export const courserProfile = () => bikeSeatProfile({ label: 'Castellan Courser', eyeM: 1.5, ink: TEAL, box: false, keys: KEYS, gauges,
  pod: { y: DIAL.x - EYE.x, z: DIAL.y - EYE.y, hw: 0.1, hh: 0.045, lean: 0.67 } });
