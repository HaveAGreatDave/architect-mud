// LIT TRIM: what a flat face is made of (RENDER_TUNE.glTrim, docs/reference/glass-notes.md "Lit trim").
//
// Window frames, cornices, sills, balconies, doors, pipes and fire escapes are flat fills (emitFlat). Each
// carries a colour with a painter's light already in it (a bright top, a dark flank) and no idea of its own
// material, so it held that light whatever the sun was doing. This works out, while a building's mesh is
// captured, the two things the wall shader needs to light one:
//   its family    a row of MAT_ORDER, from the part it belongs to or the palette its colour came from
//   its gain      what to multiply the fill by to take the painter's light back out
//
// The face stays a flat fill in the mesh, with `trim` beside it, so with the switch off nothing changes.
//
// ⚠ THE SHADES ARE KEPT PER CAPTURE, never for the session: two palettes can make one colour at two
// strengths, and an answer that depended on what was drawn first would bake differently from the live mesh.

import { WALL_COL, materialIdOf, wallMaterialOf } from '../windshield.js';
import { TRIM_GAIN_MAX, TRIM_SOFT } from '../gl/trim-face.js';

// How much of the painter's light comes out: 1 is all of it. Some is left in, since a reveal and a soffit are
// darker than their sun and sky alone would make them.
export const TRIM_UNPAINT = 0.7;

// What a part is made of, whatever colour it was given. Anything not here takes its palette's family.
// `0` is not trim: a sign, a tube of neon, a stain or a poster. 'pump' is painted metal.
export const TRIM_KINDS = {
  pipe: 'pump', conduit: 'pump', fireEscape: 'pump', streetLamp: 'pump', bollard: 'pump', signGantry: 'pump',
  tankFrame: 'struct', acUnit: 'struct', vent: 'struct', ductRun: 'metal', louvreBank: 'struct',
  shutter: 'pump', roofTank: 'struct', antennaCluster: 'struct', vendingMachine: 'pump',
  cableRun: 'plain', binStack: 'plain',
  neonArt: 0, neonRun: 0, flashWindow: 0, tag: 0, grime: 0, bladePanel: 0, signBoard: 0,
};
// The palettes the kit gives its brackets and cable runs, which are service metalwork wherever they hang.
const PAL_TRIM = { infra: 'struct' };
// A wall's family, as its trim. A cornice on a brick wall is stone and a frame round a glass one is metal.
const AS_TRIM = {
  'window grid': 'plain', glass: 'metal', frost: 'plain', brick: 'stone', plate: 'metal', lattice: 'struct', bale: 'timber', gravel: 'concrete',
};
export const trimFamilyOf = (pal) => { const m = wallMaterialOf(pal); return PAL_TRIM[pal] || AS_TRIM[m] || m; };
// A glazing bar, a door's rail or its push bar: the frame's own metal or timber, and painted metal in a stone one.
const IS_FRAME = new Set(['metal', 'brass', 'struct', 'pump', 'chrome', 'timber']);
export const barFamilyOf = (pal) => { const m = trimFamilyOf(pal); return IS_FRAME.has(m) ? m : 'pump'; };

let SHADES = null;    // 'rgb(r,g,b)' → [palette, strength], this capture's
let KIND = null;      // the part being drawn, a key of TRIM_KINDS
// Starts a capture's own list and hands back the one it replaced; pass that back when the capture ends.
export function trimCapture(list) { const was = SHADES; SHADES = list; return was; }
export function trimKind(kind) { const was = KIND; KIND = kind; return was; }
export function noteShade(css, pal, k) { if (SHADES) SHADES.set(css, [pal, k]); return css; }

// `name` is the caller's own answer (emitFlat's `trim`): a family, or 0 for none. Null is "not trim".
export function trimOf(fill, name, alpha) {
  if (!SHADES || name === 0 || !(alpha >= 0.8)) return null;
  const kind = KIND == null ? undefined : TRIM_KINDS[KIND];
  if (name == null && kind === 0) return null;
  const s = SHADES.get(fill);
  // A fire escape's rail is a fill at 0.9, and so is a dirty window: under full strength it has to say what it is.
  if (alpha < 0.95 && !name && !kind && !s) return null;
  const pal = s && WALL_COL[s[0]] ? s[0] : null;
  const family = name || kind || (pal ? trimFamilyOf(pal) : 'plain');
  const gain = s && s[1] > 0 ? Math.min(TRIM_GAIN_MAX, Math.pow(1 / s[1], TRIM_UNPAINT)) : 1;
  return { trim: Math.round(gain * 32) / 32 + (s ? 0 : TRIM_SOFT), matId: materialIdOf(family) };
}
