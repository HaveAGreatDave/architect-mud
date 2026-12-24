// CLUSTER PUCK'S PLAYERS AS THE CLOSE-UP FIGURE, in the arena (docs/proposals/cluster-puck-players-v2.md, phase 1).
//
// A skater's body, arms, legs and head are the close-up figure (gl/figure-hd.js), hung on the rink rig's 21 joints by
// rink/figure-rig.js, in his hockey gear (figure-kits.js rink, phase 2): shin guards, shoulder, elbow and hip pads
// under his sweater, padded pants and socks, painted from his club's kit (rink/figure-kit.js), his skates, gloves and
// helmet shell. Only his cage or visor and his stick are still gl/arena-mesh.js's (buildBody with `o.figure` 'kit').
// Nothing here touches the rig, so the play doesn't change.
//
// A man stays on the old body when the figure can't take him yet: a goalie (phase 4), a man with a limb off, his
// jersey pulled over his head or his gloves dropped (phase 5), and anybody whose figure hasn't been built yet in the worker
// (figure-ahead.js), or before the figure's shader has linked. Behind RINK_FIGURES.on, off until a whole game has been
// watched, as Deadball's was. From the console: __rinkFigures.on = 1.

import { figureLook } from './room-people.js';
import { HOUSE } from './house-style.js';
import { figureAhead } from '../figure-ahead.js';
import { handsUniforms, shapeMix, HAND_SHAPES } from './figure-hands.js';
import { HAND_HOLD, forearmTwist } from '../diamond/figure-rig.js';
import { rinkFigureRows, rinkFigureFit, rinkGripHold, onStick, RINK_ROW_FLOATS } from '../rink/figure-rig.js';
import { kitOf } from '../rink/hud.js';
import { createRinkKits } from '../rink/figure-kit.js';
import { lin, MAT } from './ballpark-mesh.js';
import { FIG_SLOT, handScaleOf } from '../figure.js';
import { FT_M } from '../../../../shared/world-scale.js';

const FT = 1 / FT_M;

// `on`: the switch. `hdPx`: a man this tall on the screen or taller is drawn at the figure's `hd` level, shorter at
// `lite` (the ballpark's number). The light: the barn's key from high over the ice (gl/arena-crowd.js's), how strong
// it is, the ambient and the exposure.
export const RINK_FIGURES = { on: 0, hdPx: 260, key: 1.15, amb: 0.42, expo: 1.1 };
globalThis.__rinkFigures = RINK_FIGURES;
const KEY_DIR = [0.2453, -0.4416, 0.8635], KEY_FAR = 200;

// Whether the figure can take this man yet (bodyOpts' `o`).
export function figureTakes(o) {
  if (o.goalie || o.kind !== 'skater') return false;
  if (o.missing && Object.values(o.missing).some(Boolean)) return false;
  if (o.gloves === false) return false;
  return !((o.jerseyUp || 0) > 0.3);
}

const hexRgb = (h) => { const n = parseInt(String(h || '#888888').replace('#', '').slice(0, 6), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
// The plain kit a world with no club in it wears (a forced action in the Rink Lab).
const NO_KIT = { jersey: '#2a4b8d', trim: '#e8e8e8', pants: '#16181c' };
// The gear's own colours: the skate's boot, its holder, the steel and the eyelets, the felt tongue and the laces, and
// the helmet's vents, ear loops and strap
const GEAR = { boot: '#17181b', holder: '#1d1e22', steel: '#c9ced4', felt: '#ebe8e1', trim: '#141518' };

// His look as the figure: a record to copy, by his seed, his club's kit and the level. The hair is one of the two
// shortest cuts, so it stays inside the helmet shell (the shell is sized round the street head's hair, arena-mesh.js
// HELM_C).
const looks = new Map();
export function rinkLook(W, b, level) {
  const kit = kitOf(W, b) || NO_KIT, key = `${b.seed}|${kit.jersey}|${kit.pants}|${kit.trim}|${kit.helmet}|${kit.glove}|${level}`;
  if (looks.has(key)) return looks.get(key);
  if (looks.size > 400) looks.clear();
  const fit = rinkFigureFit(b), s = b.seed >>> 0;
  const figure = {
    head: s % 4, build: fit.build, weight: fit.weight, muscle: 1, age: 0.1, cut: 'padded', gear: false, hat: 'shell',
    hair_style: s % 2, facial: s % 3 ? 'clean' : 'trimmed', layout: 0,
    skin: hexRgb(b.skin), hair: hexRgb(b.hair), iris: [92, 110, 128],
    top: hexRgb(kit.jersey), legs: hexRgb(kit.pants), shoes: [26, 26, 30], shirt: hexRgb(kit.jersey), trim: hexRgb(kit.trim),
    fabric_top: 'plain', fabric_legs: 'plain', fabric_shoes: 'leather', bottoms: '', scarf: '',
  };
  const r = figureLook({ id: 'rink:' + s, sex: 'male', sculpt: true, figure }, level);
  if (!r) { looks.set(key, null); return null; }
  // his gear in its own colours: the helmet in his club's (its helmet colour, else the sweater's), the gloves in theirs
  // with a band of the trim round the cuff, the skates black on black holders with bright steel
  const col = Float32Array.from(r.col), surf = Float32Array.from(r.surf);
  const put = (slot, hex, m) => { col.set(lin(hex), slot * 3); surf[slot] = m; };
  const helmet = kit.helmet || kit.jersey, glove = kit.glove && kit.glove !== kit.jersey ? kit.glove : kit.pants || kit.jersey;
  put(FIG_SLOT.hat, helmet, MAT.GLOSS); put(FIG_SLOT.cloak, GEAR.trim, MAT.SATIN);
  put(FIG_SLOT.shoes, GEAR.boot, MAT.GLOSS); put(FIG_SLOT.salvage, GEAR.holder, MAT.GLOSS);
  put(FIG_SLOT.specs, GEAR.steel, MAT.METAL); put(FIG_SLOT.horn, GEAR.felt, MAT.CLOTH);
  put(FIG_SLOT.pad, glove, MAT.LEATHER); put(FIG_SLOT.gear, kit.trim || '#e8e8e8', MAT.LEATHER);
  put(FIG_SLOT.shirt, kit.sock || kit.jersey, MAT.CLOTH);
  const rec = { ...r, key: { ...r.key, kit: 'rink' }, col, surf, gloves: 'full', glove: Float32Array.from(lin(glove)), clean: true, grit: 0, sway: [0, 0, 0], jiggle: null, seatJ: null };
  looks.set(key, rec);
  return rec;
}

// His record for this frame off the rig `J` (feet), or null when his figure isn't built at either level yet. `grips`
// keeps which way round each hand holds the stick from frame to frame (rinkFigureRows); `gloves` says whether his
// gloves are on, so a bare hand off the stick makes a fist.
export function rinkRecord(W, b, J, level, grips, gloves = true) {
  if (!J || J.length < 18) return null;
  for (let i = 0; i < 18; i++) if (!J[i] || !Number.isFinite(J[i][0]) || !Number.isFinite(J[i][2])) return null;
  let tpl = rinkLook(W, b, level);
  if (!tpl || !figureAhead(tpl.key)) {
    tpl = rinkLook(W, b, level === 'hd' ? 'lite' : 'hd');
    if (!tpl || !figureAhead(tpl.key)) return null;
  }
  let g = grips.get(b);
  if (!g) grips.set(b, (g = { L: false, R: false }));
  // his hands' scale (a glove's bigger), for where the shaft goes through each fist
  const hk = { L: handScaleOf(tpl.key, 1), R: handScaleOf(tpl.key, -1) };
  const rows = rinkFigureRows(J, new Float32Array(RINK_ROW_FLOATS), g, hk), tw = forearmTwist(rows);
  const st = { L: onStick(J, 'L'), R: onStick(J, 'R') };
  const hand = (S) => shapeMix([[st[S] ? HAND_HOLD.bat : gloves ? HAND_HOLD.free : HAND_SHAPES.fist, 1]]);
  return { ...tpl, rows, hands: handsUniforms(hand('L'), hand('R'), tw.L, tw.R, st.L ? rinkGripHold(hk.L, g.elL && g.elL.tilt) : null, st.R ? rinkGripHold(hk.R, g.elR && g.elR.tilt) : null), blink: 0 };
}

// The arena's players as figures. `layerOf()` is the arena's figure layer (Ken's, which the close-up fans share), or
// null before there is one. Each frame: begin(), then take() for each man (true when he's drawn as the figure, so the
// old body leaves him out), then draw() once in the picture and, with the bodies reflected, once in the ice.
export function createArenaFigures(layerOf) {
  const grips = new WeakMap(), recs = [];
  // the kit atlas (rink/figure-kit.js), made with the first draw
  let kits = null;
  // the picture's matrix (feet, shaken) in metres
  const toM = (vp, shake) => {
    const m = new Float32Array(vp);
    for (let c = 0; c < 4; c++) { m[c * 4] += shake[0] * vp[c * 4 + 3]; m[c * 4 + 1] += shake[1] * vp[c * 4 + 3]; }
    for (let i = 0; i < 12; i++) m[i] *= FT;
    return m;
  };
  return {
    begin() { recs.length = 0; },
    // `pxTall` how tall he stands on the screen, for the level
    take(W, b, J, o, pxTall) {
      if (!RINK_FIGURES.on || !figureTakes(o)) return false;
      const fig = layerOf();
      if (!fig || !fig.ready) return false;
      const r = rinkRecord(W, b, J, pxTall > RINK_FIGURES.hdPx ? 'hd' : 'lite', grips, o.gloves !== false);
      if (!r) return false;
      r.kitM = { kit: o.kit || kitOf(W, b) || NO_KIT, num: o.num, name: o.name };
      recs.push(r);
      return 'kit';
    },
    get count() { return recs.length; },
    // them into the depth the comic lines are found from (arena.js `lines`), so the lines of what's behind a man
    // aren't drawn across him
    depth(gl, vp, shake = [0, 0]) {
      const fig = layerOf();
      if (!recs.length || !fig || !fig.ready) return false;
      const cull = gl.isEnabled(gl.CULL_FACE);
      gl.disable(gl.CULL_FACE);
      const ok = fig.depth(toM(vp, shake), recs);
      if (cull) gl.enable(gl.CULL_FACE);
      return ok;
    },
    // `vp` the picture's (feet), `eye` the camera (feet), `w`×`h` the target, `shake` the picture's. `ink` off for
    // the reflection, which is drawn dim and blurred under the ice.
    draw(gl, vp, eye, w, h, shake = [0, 0], { ink = true, mourn = 0 } = {}) {
      const fig = layerOf();
      if (!recs.length || !fig || !fig.ready) return 0;
      const vpM = toM(vp, shake);
      // each man's kit off the atlas, on units 2 and 3 for the shader (3 is the logo's, never read: no patch)
      kits ||= createRinkKits(gl);
      kits.tick();
      for (const r of recs) r.kit = r.kitM ? kits.kitFor(r.kitM) : null;
      const unit0 = gl.getParameter(gl.ACTIVE_TEXTURE);
      gl.activeTexture(gl.TEXTURE2); const u2 = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindTexture(gl.TEXTURE_2D, kits.tex);
      gl.activeTexture(gl.TEXTURE3); const u3 = gl.getParameter(gl.TEXTURE_BINDING_2D); gl.bindTexture(gl.TEXTURE_2D, kits.tex);
      const eyeM = eye.map((v) => v / FT), kpx = h / 900, cull = gl.isEnabled(gl.CULL_FACE);
      gl.disable(gl.CULL_FACE);
      if (ink) fig.ink(vpM, recs, (P) => {
        gl.uniform2f(P.u('uRes'), w, h);
        gl.uniform4f(P.u('uInk'), 0.01, HOUSE.px[0] * kpx, HOUSE.px[1] * kpx, 0);
        gl.uniform3fv(P.u('uEyeI'), eyeM);
        gl.uniform1f(P.u('uBack'), 0.02);
        gl.uniform3fv(P.u('uCol'), HOUSE.ink);
        gl.uniform3f(P.u('uKey'), KEY_DIR[0], KEY_DIR[1], KEY_DIR[2]);
        gl.uniform1f(P.u('uWeigh'), HOUSE.weigh);
      });
      // the key a long way off along KEY_DIR from the first of them, so it's a direction, brought to its strength there
      const o = recs[0].rows, lamps = new Float32Array(18), lampK = new Float32Array(6), grey = 1 - 0.3 * mourn;
      lamps.set([o[3] + KEY_DIR[0] * KEY_FAR, o[7] + KEY_DIR[1] * KEY_FAR, o[11] + KEY_DIR[2] * KEY_FAR], 0);
      lampK[0] = RINK_FIGURES.key * grey * (1 + 1.1 * KEY_FAR * KEY_FAR);
      fig.draw(vpM, recs, (P) => {
        gl.uniform3fv(P.u('uEye'), eyeM);
        gl.uniform3fv(P.u('uLampP'), lamps); gl.uniform1fv(P.u('uLampK'), lampK); gl.uniform1i(P.u('uLampN'), 1);
        gl.uniform3f(P.u('uLampC'), 1, 0.98, 0.94);
        gl.uniform1i(P.u('uWinCount'), 0); gl.uniform1fv(P.u('uWinK'), new Float32Array(3));
        gl.uniform4f(P.u('uAnnex'), 0, 0, 0, 0);
        gl.uniform1f(P.u('uOutZ'), 1e6); gl.uniform3f(P.u('uOutRing'), -1e6, 1e6, -1e6);
        gl.uniform3f(P.u('uWinC'), 0, 0, 0);
        const a = RINK_FIGURES.amb * grey;
        gl.uniform3f(P.u('uAmb'), a, a * 1.02, a * 1.08);
        gl.uniform1f(P.u('uExpo'), RINK_FIGURES.expo);
        gl.uniform1f(P.u('uComic'), 1);
        gl.uniform2f(P.u('uRes'), w, h);
      });
      gl.bindVertexArray(null);
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, u2);
      gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, u3);
      gl.activeTexture(unit0);
      if (cull) gl.enable(gl.CULL_FACE);
      gl.depthFunc(gl.LEQUAL);   // (the figure's draw leaves LESS; the arena draws with LEQUAL)
      return recs.length;
    },
  };
}
