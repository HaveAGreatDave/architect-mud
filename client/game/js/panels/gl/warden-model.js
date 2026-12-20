// The WARDEN plate camera's pieces (docs/proposals/specter-patrols.md), for gl/street-beasts.js: each is a recipe built
// once like a bestiary entry, and the street poses them every frame (panels/warden-view.js). The pole stands still;
// the head pans and tilts, the lens slides out along the head's aim, and the lights swap between lit and dark pieces,
// since a built piece doesn't change.
//
// Metres, +Y up, +Z ahead. The head and the lens are built about their own middle, so the street's turn (`hd`) and
// tilt (`rear`) pivot them in place; the pole is built from the ground up.
import { tube, blob, glow, MAT } from './beast-kit.js';

export const WARDEN_DIM = {
  POLE_H: 4.3,   // the top of the pole
  HEAD_Y: 3.75,  // the head's middle
  ARM: 0.32,     // the head's middle out from the pole's axis
  LENS: 0.15,    // the lens's middle ahead of the head's, racked in
  RACK: 0.14,    // how far the lens racks out
  BAR_Y: 4.08,   // the light bar
};
const D = WARDEN_DIM;
const POLE = '#262b33', BOX = '#121418', TRIM = '#3a4250';
const HEAD_LAMP = { scan: '#ffa424', amber: '#ffb020', red: '#ff2a30' };

function pole(M) {
  tube(M, [[0, 0, 0], [0, D.POLE_H, 0]], [0.07, 0.055], { ring: 10, seg: 2, col: POLE, mat: MAT.METAL });
  blob(M, [0, 0.05, 0], [0.14, 0.05, 0.14], { col: TRIM, mat: MAT.METAL, nu: 10, nv: 4 });
  // the arm out to the head, and the junction box with the plate on it
  tube(M, [[0, D.HEAD_Y + 0.12, 0], [0, D.HEAD_Y + 0.12, D.ARM]], [0.03, 0.03], { ring: 8, seg: 1, col: POLE, mat: MAT.METAL });
  blob(M, [0, 2.4, 0.07], [0.11, 0.17, 0.05], { e1: 0.2, e2: 0.2, col: '#1a1e24', mat: MAT.SATIN });
  blob(M, [0, 2.48, 0.122], [0.07, 0.03, 0.004], { e1: 0.1, e2: 0.1, col: '#d9dee6', mat: MAT.SATIN });
  // the solar panel on top, tilted to the south sky
  blob(M, [0, D.POLE_H + 0.04, -0.05], [0.36, 0.015, 0.26], { e1: 0.1, e2: 0.1, col: '#1b2a4a', mat: MAT.SATIN });
  blob(M, [0, D.POLE_H + 0.02, -0.05], [0.38, 0.01, 0.28], { e1: 0.1, e2: 0.1, col: TRIM, mat: MAT.METAL });
  // the beacon's housing with its lamp dark; an alarm flashes the lit lamp over it (warden_bar_red, a touch bigger)
  blob(M, [0, D.BAR_Y, 0.04], [0.2, 0.03, 0.05], { e1: 0.2, e2: 0.2, col: BOX, mat: MAT.SATIN });
  blob(M, [0, D.BAR_Y, 0.04], [0.16, 0.022, 0.03], { col: '#3a0a10', mat: MAT.SATIN });
}
function head(M, status) {
  blob(M, [0, 0, 0], [0.11, 0.085, 0.16], { e1: 0.25, e2: 0.3, col: BOX, mat: MAT.SATIN, nu: 16, nv: 8 });
  blob(M, [0, 0.095, -0.01], [0.13, 0.012, 0.19], { e1: 0.2, e2: 0.2, col: TRIM, mat: MAT.METAL });
  // the lens barrel's collar, at the front
  tube(M, [[0, 0, 0.13], [0, 0, 0.17]], [0.06, 0.06], { ring: 14, seg: 1, col: TRIM, mat: MAT.METAL });
  // the status light on the top at the back, and the scan lamp, a strip under the collar that looks where the lens
  // looks: amber while it scans (dim) or follows somebody (bright), red in an alarm, dark only for the bare piece
  const col = HEAD_LAMP[status] || '#1a2420';
  if (!status) { blob(M, [0.06, 0.1, -0.1], [0.012, 0.008, 0.012], { col, mat: MAT.SATIN }); return; }
  const k = status === 'scan' ? 0.55 : 1;
  glow(M, [0.06, 0.1, -0.1], [0.012, 0.008, 0.012], col, { halo: 0.8 * k, light: 0.3 * k });
  glow(M, [0, -0.07, 0.15], [0.05, 0.009, 0.012], col, { halo: 0.9 * k, haloR: 4, light: 1.6 * k });
}
function lens(M) {
  tube(M, [[0, 0, -0.09], [0, 0, 0.09]], [0.045, 0.04], { ring: 14, seg: 1, col: '#1a1d22', mat: MAT.METAL });
  blob(M, [0, 0, 0.092], [0.034, 0.034, 0.008], { col: '#0a1830', mat: MAT.SATIN, nu: 12, nv: 4 });
  glow(M, [0, 0, 0.098], 0.012, '#3a6aa0', { halo: 0.2 });
}
function bar(M) {
  glow(M, [0, 0, 0], [0.17, 0.025, 0.034], '#ff2e3a', { halo: 1, haloR: 5, light: 1 });
}
// The patch of amber the scan lamp throws on the pavement where the lens is looking: a thin disc with a wide halo,
// placed each frame at the aim's ground point, so the sweep reads from down the street
function spot(M) {
  glow(M, [0, 0.03, 0], [0.03, 0.003, 0.03], '#ffa424', { halo: 0.45, haloR: 40, light: 2.2 });
}

export const WARDEN_PROPS = {
  warden_pole: { group: 'prop', build: (M) => pole(M) },
  warden_head: { group: 'prop', build: (M) => head(M, null) },
  warden_head_scan: { group: 'prop', build: (M) => head(M, 'scan') },
  warden_head_amber: { group: 'prop', build: (M) => head(M, 'amber') },
  warden_head_red: { group: 'prop', build: (M) => head(M, 'red') },
  warden_lens: { group: 'prop', build: (M) => lens(M) },
  warden_bar_red: { group: 'prop', build: (M) => bar(M) },
  warden_spot: { group: 'prop', build: (M) => spot(M) },
};
