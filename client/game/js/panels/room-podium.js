// THE PODIUM: the In Between's computer, standing in for its MORPHEX in the room walked in GLASS (docs/proposals/
// the-inbetween.md, phase 3). A slender chrome stem on a ring of light, carrying an old bubble-screened CRT in pearl and
// chrome with a laser turret on top. It rises out of the floor when the attendant points you to it. Use it and you
// step onto the pad in front of it, a wireframe of light, seen from your own eyes, and the choices come up on its
// screen. Pick, and the wireframe of you takes the draft as you go; print, and the laser sweeps you from head to foot,
// turning the wireframe into the body you chose.
//
// It decides nothing. The choices and the lines they send are the pod's (morphex-draft.js): `morphex hair color …` and
// the rest (plugins/cosmetic-machine), which charge and refuse as they always have, and the body you come out in is the
// one the server sends back in `room_people`. Keeping the body you have sends `morphex closed`, as the 2D panel does.
//
// Two halves. podiumModel(L, spec) draws the thing (the room's `flags.room.podium`, room-layout.js podiumSpecOf) into
// batches, risen or not, idle or working; freelook-view.js hangs them on the room every frame. createPodium(...) is a
// session, with the interface room-morphex.js's pod has: frame(now) → { cam, props, glass, halos, glows }, self(now) →
// your body, looked(look), close(); it calls done({ at, yaw }) when you're printed.

import { createBatch, grid, ellipsoid, vtx, lin, MAT } from './gl/ballpark-mesh.js';
import { roomYaw } from '../../../shared/room-layout.js';
import { playerFigure } from '../../../shared/player-figure.js';
import { figureWorn } from '../../../shared/paper-doll.js';
import { HAIR_STYLE_NAMES, FACE, FACE_TUNE, FACE_PAINT, TUNE_MIN, TUNE_MAX, TATTOO_PLACES, TATTOO_INKS, BODY_TUNE } from '../../../shared/morphex-catalog.js';
import { HAIR_COLORS, HAIR_LENGTHS, EYE_COLORS, SWATCH, label, copyLook, draftGet, draftSet, draftOrders, applySexDefault } from './morphex-draft.js';
import { quadMatrix } from './room-lock.js';
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';
import { ARRIVAL_PACE } from './cine-cam.js';
import { sparkShimmer } from '../../../shared/spark-sfx.js';
import { imperialUnits } from '../../../shared/settings.js';

const CSS = await loadCss(new URL('./room-podium.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('pdm-css')) return;
  const s = document.createElement('style'); s.id = 'pdm-css'; s.textContent = CSS; document.head.appendChild(s);
  // the screen's faces: a DEC terminal's for the words, wide pixel capitals for the heading (docs/reference/fonts.md)
  for (const [fam, file] of [['PDM VT323', 'vt323.woff2'], ['PDM Sixtyfour', 'sixtyfour.woff2']]) {
    try { const f = new FontFace(fam, `url(${new URL('../../../shared/fonts/' + file, import.meta.url)})`); document.fonts.add(f); f.load().catch(() => {}); } catch { /* the fallbacks are monospace */ }
  }
}

const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const norm2 = (a) => { const l = Math.hypot(a[0], a[1]) || 1; return [a[0] / l, a[1] / l]; };
const sub3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len3 = (a) => Math.hypot(a[0], a[1], a[2]);
const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
// a camera at `eye` looking at `at`, as the pod's (yaw and pitch in radians, the room's world frame)
const look = (eye, at, fov) => { const d = sub3(at, eye), l = len3(d) || 1; return { eye, yaw: Math.atan2(d[0] / l, d[2] / l), pitch: Math.asin(Math.max(-1, Math.min(1, d[1] / l))), fov, mode: 'free' }; };

// ── THE SET ─────────────────────────────────────────────────────────────────────────────────────────────────────
// A big old console set of about 32 inches on a slender chrome column: a silver-grey cabinet in textured plastic, its CRT's
// hood behind in graphite with cooling ribs, a smoked bezel round the tube with a polished ring at its lip, and under
// the glass a brushed aluminium strip with the speaker's slots, five push buttons, the power lamp and a knurled knob.
// The glass is a CRT's: only a little convex, a curve you see in the light running over it, never a dome.
// Materials are ROOM's (gl/interiors.js): 50 textured plastic, 51 brushed metal, 52 a CRT's glass, 45 chrome, 49
// polish, 4 gloss, 13 matte, 40 lit by nothing (the rings, the lamp).
const M_PLASTIC = 50, M_BRUSHED = 51, M_CRT = 52, M_CHROME = 45, M_POLISH = 49, M_GLOSS = 4, M_MATTE = 13, M_LIT = 40;
// its measures, metres: the picture's width and height and the height of its middle; how far the set sits forward of
// its column; the cabinet's half-width and its top and bottom from the picture's middle; the bezel's opening
const SW = 0.66, SH = 0.5, SY = 1.42, ZH = 0.16, RISE_S = 2.8, FRONT_M = 0.95 + ZH;
const CAB_HW = 0.45, CAB_TOP = 0.36, CAB_BOT = -0.47, CY = SY + (CAB_TOP + CAB_BOT) / 2, CAB_HH = (CAB_TOP - CAB_BOT) / 2;
const OPEN = [0.37, 0.29], STRIP_Y = SY - 0.372, STRIP_HH = 0.055, STRIP_HW = 0.36;
// a squircle's point at angle a (exponent 4 or 5: a TV tube's corners, rounder or squarer)
const sq = (a, hw, hh, e = 4) => { const c = Math.cos(a), s = Math.sin(a); return [hw * Math.sign(c) * Math.abs(c) ** (2 / e), hh * Math.sign(s) * Math.abs(s) ** (2 / e)]; };
const IVORY = lin('#c4c6c6'), FACEPLATE = lin('#d9dad6'), GRAPHITE = lin('#3a3d42'), SEAM = lin('#191b1e'), SMOKE = lin('#12161b'), CHROME = lin('#d3d9e0'),
  BRUSHED = lin('#b9bec4'), SLOT = lin('#0b0c0e'), KEY = lin('#2b2e33'), DARK = lin('#5d6670'), CYAN = lin('#3fe2ff'), PALE = lin('#bdf4ff');
const GLOW = (k) => CYAN.map((c) => c * 1.6 * k + 0.02);
// one soft ball of light into the halo batch, as the pod's steam
function puff(b, c, r, col, k) {
  if (k < 0.004) return;
  const nu = 8, nv = 5, pt = (i, j) => { const a = (i / nu) * Math.PI * 2, e = -Math.PI / 2 + (j / nv) * Math.PI; return [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]; };
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const q = [pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)];
    for (const m of [0, 1, 2, 0, 2, 3]) { const d = q[m]; vtx(b, [c[0] + d[0] * r, c[1] + d[1] * r, c[2] + d[2] * r], d, [k, 0], col, 40); }
  }
}

// ── THE PICTURE ON THE TUBE ─────────────────────────────────────────────────────────────────────────────────────
// Painted on a canvas and laid on the phosphor as a texture (gl/interiors.js drawExtra `pic`). While the set rises the
// tube warms up as an old one did, a line of light opening out to the whole screen; then the line is typed out with a
// block cursor after it. Under the menu it's the bare phosphor, so the page over the glass reads.
const PROMPT = ['Become who you', 'always were'];
const PIC_W = 640, PIC_H = 480;
let fontsReady = false, fontsAsked = false;
function ensureFonts() {
  if (fontsAsked || typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  fontsAsked = true;
  // the screen's faces: a DEC terminal's for the words, wide pixel capitals for the heading (docs/reference/fonts.md)
  const all = [['PDM VT323', 'vt323.woff2'], ['PDM Sixtyfour', 'sixtyfour.woff2']].map(([fam, file]) => {
    try { const f = new FontFace(fam, `url(${new URL('../../../shared/fonts/' + file, import.meta.url)})`); document.fonts.add(f); return f.load(); } catch { return Promise.resolve(); }
  });
  Promise.all(all).then(() => { fontsReady = true; }, () => { fontsReady = true; });
}
function screenPainter() {
  const c = document.createElement('canvas'); c.width = PIC_W; c.height = PIC_H;
  const g = c.getContext('2d');
  // the scan lines and the tube's dark corners, drawn once
  const over = document.createElement('canvas'); over.width = PIC_W; over.height = PIC_H;
  const o = over.getContext('2d');
  for (let y = 0; y < PIC_H; y += 4) { o.fillStyle = 'rgba(0,0,0,0.3)'; o.fillRect(0, y + 2, PIC_W, 2); }
  const vg = o.createRadialGradient(PIC_W / 2, PIC_H / 2, PIC_H * 0.28, PIC_W / 2, PIC_H / 2, PIC_W * 0.62);
  vg.addColorStop(0, 'rgba(0,0,0,0)'); vg.addColorStop(0.7, 'rgba(0,0,0,0.35)'); vg.addColorStop(1, 'rgba(0,0,0,0.92)');
  o.fillStyle = vg; o.fillRect(0, 0, PIC_W, PIC_H);
  const P = { canvas: c, ver: 0, key: '', last: -1e9 };
  P.paint = (now, live, page, typeAt) => {
    const typed = typeAt == null ? 0 : Math.max(0, Math.floor((now - typeAt - 700) / 62));
    const key = [Math.round(live * 40), page ? 1 : 0, typed, Math.floor(now / 530) % 2, fontsReady ? 1 : 0].join();
    // the slow roll bar moves on its own, so a few times a second whatever's changed
    if (key === P.key && now - P.last < 140) return P;
    P.key = key; P.last = now; P.ver++;
    const T = now / 1000, W = PIC_W, H = PIC_H;
    g.globalCompositeOperation = 'source-over'; g.shadowBlur = 0;
    g.fillStyle = '#020507'; g.fillRect(0, 0, W, H);
    if (live > 0) {
      // the phosphor's own faint light, brightest in the middle
      const bg = g.createRadialGradient(W / 2, H * 0.46, 10, W / 2, H / 2, W * 0.6);
      bg.addColorStop(0, `rgba(22,74,88,${0.85 * live})`); bg.addColorStop(1, 'rgba(4,14,18,0)');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
    }
    if (live < 1) {
      // warming up: a line of light across the middle that opens out to the whole tube
      const k = live, hh = Math.max(2, (H / 2) * k * k * k);
      const ln = g.createLinearGradient(0, H / 2 - hh, 0, H / 2 + hh);
      ln.addColorStop(0, 'rgba(120,230,255,0)'); ln.addColorStop(0.5, `rgba(215,250,255,${0.9 * (1 - k * 0.7)})`); ln.addColorStop(1, 'rgba(120,230,255,0)');
      g.fillStyle = ln; g.fillRect(W * (0.5 - Math.min(0.5, k * 4)), H / 2 - hh, W * Math.min(1, k * 8), hh * 2);
    } else if (!page) {
      // the line, typed, and the cursor after it
      g.font = `88px ${fontsReady ? '"PDM VT323", ' : ''}monospace`;
      g.textAlign = 'left'; g.textBaseline = 'alphabetic';
      g.shadowColor = 'rgba(63,226,255,0.95)'; g.shadowBlur = 26; g.fillStyle = '#d4fbff';
      let left = typed, cx = 0, cy = 0;
      const ys = [H * 0.46, H * 0.46 + 96];
      PROMPT.forEach((line, i) => {
        const w = g.measureText(line).width, x0 = (W - w) / 2, n = Math.max(0, Math.min(line.length, left));
        if (n > 0) g.fillText(line.slice(0, n), x0, ys[i]);
        if (left >= 0) { cx = x0 + g.measureText(line.slice(0, n)).width + (n === line.length && i < PROMPT.length - 1 ? 0 : 6); cy = ys[i]; }
        if (left < line.length) left = -1; else left -= line.length;
      });
      const done = typed >= PROMPT.join('').length, on = !done || Math.floor(now / 530) % 2 === 0;
      if (on) g.fillRect(cx, cy - 64, 34, 72);
      g.shadowBlur = 0;
    }
    if (live > 0) {
      // the roll bar, faint, drifting down the tube
      const ry = (((T * 0.11) % 1.4) - 0.2) * H, rb = g.createLinearGradient(0, ry - 60, 0, ry + 60);
      rb.addColorStop(0, 'rgba(150,240,255,0)'); rb.addColorStop(0.5, `rgba(150,240,255,${0.06 * live})`); rb.addColorStop(1, 'rgba(150,240,255,0)');
      g.fillStyle = rb; g.fillRect(0, ry - 60, W, 120);
    }
    g.drawImage(over, 0, 0);
    return P;
  };
  return P;
}

/**
 * The podium of one room: `spec` is room-layout.js podiumSpecOf's { at, pad, face }. Its frame: x across the screen,
 * y up, z out of the screen toward where the camera stands to watch you on the pad.
 */
export function podiumModel(L, spec) {
  ensureFonts();
  const C = spec.at, Pd0 = spec.pad, F = spec.face;
  const mid = [(C[0] + Pd0[0]) / 2, (C[1] + Pd0[1]) / 2], K = [mid[0] + F[0] * 2.5, mid[1] + F[1] * 2.5];
  const N = norm2([K[0] - C[0], K[1] - C[1]]), A = [N[1], -N[0]];
  // the pad you're printed on, square in front of the screen: you use it in first person, behind your own eyes, so you
  // stand where you can read it (spec.pad only turns the set)
  const Pd = [C[0] + N[0] * FRONT_M, C[1] + N[1] * FRONT_M];
  const W = (x, y, z) => L.world(C[0] + A[0] * x + N[0] * z, C[1] + A[1] * x + N[1] * z, y);
  const props = createBatch(24000), glass = createBatch(4096), halos = createBatch(16000), screen = createBatch(4096);
  const pic = typeof document !== 'undefined' ? screenPainter() : null;
  // the pad's middle in the podium's frame
  const pdx = (Pd[0] - C[0]) * A[0] + (Pd[1] - C[1]) * A[1], pdz = (Pd[0] - C[0]) * N[0] + (Pd[1] - C[1]) * N[1];

  // THE COMPASS (spec.compass [u, v, r]): a rose painted on the floor in light, its long point at north. North is the
  // void room's own (gl/room-mesh.js voidRoom.north): the way the zone's north exit opens, or the back wall without one.
  const CP = spec.compass || null;
  let compassRose = null;
  if (CP) {
    const hu = (L.w || 0) / 2, D = L.d || 0;
    const nx = (L.spec?.openings || []).find((q) => q.dir === 'north' && q.wall && Number.isFinite(q.a) && Number.isFinite(q.b));
    const m = nx ? (nx.a + nx.b) / 2 : 0;
    const [nu, nv] = !nx ? [0, D] : nx.wall === 'front' ? [m, 0] : nx.wall === 'left' ? [-hu, m] : nx.wall === 'right' ? [hu, m] : [m, D];
    const nN = norm2([nu - CP[0], nv - CP[1]]), nE = [-nN[1], nN[0]], R = CP[2];
    // a point on the floor at `n` metres north and `e` east of the rose's middle, `y` up
    const at = (n, e, y = 0.015) => L.world(CP[0] + nN[0] * n + nE[0] * e, CP[1] + nN[1] * n + nE[1] * e, y);
    const below = at(0, 0, -1);
    // a painted stroke from a to b ([n, e]), `w` wide
    const stroke = (b, a, c, w, col) => {
      const dn = c[0] - a[0], de = c[1] - a[1], l = Math.hypot(dn, de) || 1, pn = (-de / l) * w / 2, pe = (dn / l) * w / 2;
      const q = [[a[0] - pn, a[1] - pe], [a[0] + pn, a[1] + pe], [c[0] - pn, c[1] - pe], [c[0] + pn, c[1] + pe]];
      grid(b, 2, 2, (i, j) => at(...q[i * 2 + j]), { wrap: false, col, mat: M_LIT, centre: below });
    };
    // a filled triangle, as a strip folded to a point
    const tri = (b, p0, p1, p2, col, y) => grid(b, 2, 2, (i, j) => at(...[p0, p1, p2, p2][i * 2 + j], y), { wrap: false, col, mat: M_LIT, centre: below });
    // a flat ring on the floor
    const band = (b, r, w, col, y) => grid(b, 2, 72, (i, j) => { const a = j / 72 * Math.PI * 2, rr = r + (i ? w / 2 : -w / 2); return at(Math.cos(a) * rr, Math.sin(a) * rr, y); }, { col, mat: M_LIT, centre: below });
    compassRose = (b, halos, glows, T) => {
      const k = 0.85 + 0.15 * Math.sin(T * 0.8), dim = GLOW(0.35 * k), mid = GLOW(0.6 * k), hot = GLOW(1.1 * k);
      band(b, R, 0.018, mid); band(b, R * 0.78, 0.008, dim); band(b, R * 0.18, 0.01, mid, 0.045);   // on top of the star's points, which all meet under it
      // the ticks round the rim, every 10 degrees, longer on the eight winds
      for (let i = 0; i < 36; i++) {
        const a = i / 36 * Math.PI * 2, long = i % 9 === 0 ? 0.13 : 0.05, c = Math.cos(a), s = Math.sin(a);
        stroke(b, [c * R, s * R], [c * (R - long * R), s * (R - long * R)], 0.008, i % 9 === 0 ? mid : dim);
      }
      // the star: four long points on the winds, four short between, each a lit half and a dim half
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * Math.PI * 2, l = (i % 2 ? 0.48 : i === 0 ? 0.95 : 0.74) * R, wd = (i % 2 ? 0.06 : 0.1) * R;
        const tip = [Math.cos(a) * l, Math.sin(a) * l], sl = [Math.cos(a + Math.PI / 2) * wd, Math.sin(a + Math.PI / 2) * wd], sr = [-sl[0], -sl[1]];
        // each half at its own height: sixteen triangles meet at the middle, and on one plane they fought there
        tri(b, [0, 0], sl, tip, i === 0 ? hot : i % 2 ? dim : mid, 0.018 + i * 0.003);
        tri(b, [0, 0], sr, tip, i === 0 ? GLOW(0.8 * k) : dim, 0.0195 + i * 0.003);
      }
      // the N past the north point, upright to someone stood south of the rose looking north
      const nh = 0.16 * R, nw = 0.11 * R, n0 = R * 1.1;
      stroke(b, [n0, -nw / 2], [n0 + nh, -nw / 2], 0.022 * R + 0.006, hot);
      stroke(b, [n0 + nh, -nw / 2], [n0, nw / 2], 0.022 * R + 0.006, hot);
      stroke(b, [n0, nw / 2], [n0 + nh, nw / 2], 0.022 * R + 0.006, hot);
      puff(halos, at(R * 0.95, 0, 0.02), 0.08, [0.6, 1, 1], 0.25 * k);
      glows.push({ p: at(0, 0, 0.3), c: [0.15 * k, 0.5 * k, 0.6 * k], r: R * 1.8 });
    };
  }

  // growth: the stem g (0 to 1) and the head h, so it rises out of a pool of light and the set opens out on top
  let g = 1, h = 1, liveAt = null;
  const stemP = (x, y, z) => W(x, y * g, z);
  const headP = (x, y, z) => W(x * h, SY * g + (y - SY) * h, (z + ZH) * h);
  // a lathe up the stem: radius at each of `ys`
  function lathe(ys, rs, col, mat, P = stemP, segs = 36) {
    grid(props, ys.length, segs, (i, j) => { const a = j / segs * Math.PI * 2; return P(Math.cos(a) * rs[i], ys[i], Math.sin(a) * rs[i]); }, { col, mat });
  }
  // a thin ring lying level at height y, radius r, tube t
  function ring(b, y, r, t, col, mat, P = stemP) {
    grid(b, 5, 40, (i, j) => { const a = j / 40 * Math.PI * 2, e = i / 4 * Math.PI * 2, rr = r + Math.cos(e) * t; return P(Math.cos(a) * rr, y + Math.sin(e) * t, Math.sin(a) * rr); }, { col, mat });
  }
  // a lathe on the set's own front-to-back axis at (x, y): rows [z, r]; `ridge` cuts that many knurls in a row's rim
  function spin(b, x, y, rows, col, mat, segs = 40, ridge = null) {
    grid(b, rows.length, segs, (i, j) => {
      const a = j / segs * Math.PI * 2, [z, r0] = rows[i], r = ridge && ridge[i] ? r0 * (1 + 0.05 * (j % 2 ? 1 : -1)) : r0;
      return headP(x + Math.cos(a) * r, y + Math.sin(a) * r, z);
    }, { col, mat, centre: headP(x, y, rows[0][0] - 0.05) });
  }
  // a box on the set, its faces turned out from its middle
  function lbox(b, x0, x1, y0, y1, z0, z1, col, mat) {
    const c = headP((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    const f = (pts) => grid(b, 2, 2, (i, j) => headP(...pts[i * 2 + j]), { wrap: false, col, mat, centre: c });
    f([[x0, y0, z1], [x1, y0, z1], [x0, y1, z1], [x1, y1, z1]]);
    f([[x0, y0, z0], [x0, y0, z1], [x0, y1, z0], [x0, y1, z1]]); f([[x1, y0, z0], [x1, y0, z1], [x1, y1, z0], [x1, y1, z1]]);
    f([[x0, y1, z0], [x1, y1, z0], [x0, y1, z1], [x1, y1, z1]]); f([[x0, y0, z0], [x1, y0, z0], [x0, y0, z1], [x1, y0, z1]]);
  }
  // a tube of radius t following a squircle (hw, hh, e) round (0, cy) at depth z: a trim ring
  function trim(b, hw, hh, e, cy, z, t, col, mat) {
    const at = (a) => sq(a, hw, hh, e);
    grid(b, 7, 72, (i, j) => {
      const a = j / 72 * Math.PI * 2, p = at(a), p1 = at(a + 0.01), p0 = at(a - 0.01), dx = p1[0] - p0[0], dy = p1[1] - p0[1], l = Math.hypot(dx, dy) || 1;
      const nx = dy / l, ny = -dx / l, w = i / 6 * Math.PI * 2;
      return headP(p[0] + nx * Math.cos(w) * t, cy + p[1] + ny * Math.cos(w) * t, z + Math.sin(w) * t);
    }, { col, mat });
  }
  // the tube's face: (u, v) across it, -1 to 1, on a surface bulging out to `sag` at its middle from z0 at its edge
  const screenAt = (u, v, z0, sag, grow = 0) => {
    const [x, y] = sq(Math.atan2(v, u), SW / 2 + grow, SH / 2 + grow, 4.5), r = Math.min(1, Math.hypot(u, v));
    return [x * r, SY + y * r, z0 + sag * (1 - r * r)];
  };

  // the screen's four corners just in front of the glass, for the page laid over it (top-left, top-right, bottom-right, bottom-left)
  const cz = 0.125 + ZH;
  const card = () => [W(-SW / 2, SY + SH / 2, cz), W(SW / 2, SY + SH / 2, cz), W(SW / 2, SY - SH / 2, cz), W(-SW / 2, SY - SH / 2, cz)];

  /**
   * Draw it. o: rise 0..1 (0 not yet risen); aim, the world point the laser turret looks at (or null); laser, the
   * print line's height on you in metres off the floor (or null); page, true while the menu is laid over the glass;
   * pulse, ms of the last pick (the screen brightens).
   */
  function frame(now, o = {}) {
    props.n = 0; glass.n = 0; halos.n = 0; screen.n = 0;
    const k = o.rise ?? 1, T = now / 1000;
    const glows = [];
    // (the compass is painted there from the start, before the set rises)
    if (compassRose) compassRose(props, halos, glows, T);
    if (k <= 0) { liveAt = null; return { props, glass, halos, glows, screen, pic }; }
    g = Math.max(0.002, ease(k / 0.55)); h = Math.max(0.002, ease((k - 0.38) / 0.62));
    const live = clamp01((k - 0.7) / 0.3);
    if (live >= 1 && liveAt == null) liveAt = now;
    // the pool of light it rises from, and the ring it stands in
    ring(props, 0.012, 0.42, 0.012, GLOW(0.9), M_LIT, (x, y, z) => W(x * Math.min(1, k * 3), y, z * Math.min(1, k * 3)));
    lathe([0, 0.035, 0.05, 0.062, 0.07], [0.34, 0.34, 0.325, 0.29, 0], DARK, M_POLISH, (x, y, z) => W(x, y * Math.min(1, k * 4), z), 48);
    ring(props, 0.05, 0.33, 0.006, CHROME, M_CHROME, (x, y, z) => W(x, y * Math.min(1, k * 4), z));
    // the column: flared at the foot, a waist, and a cup that takes the saddle under the set
    lathe([0.06, 0.1, 0.18, 0.5, 0.72, 0.84, 0.9, 0.935], [0.15, 0.115, 0.07, 0.045, 0.042, 0.055, 0.09, 0.1], CHROME, M_CHROME);
    // three rings of light round it, slowly turning and breathing
    for (let i = 0; i < 3; i++) ring(props, 0.3 + i * 0.18 + 0.018 * Math.sin(T * 1.3 + i * 2.1), 0.12 + 0.025 * Math.sin(T * 0.9 + i), 0.004, PALE.map((c) => c * 1.3), M_LIT);
    if (h > 0.01) {
      const cen = headP(0, CY, -0.2);
      // the saddle the set sits in, polished
      ellipsoid(props, headP(0, SY + CAB_BOT - 0.012, -0.17), [[A[0], 0, A[1]], [0, 1, 0], [N[0], 0, N[1]]], [0.24 * h, 0.03 * h, 0.2 * h], 6, 24, CHROME, M_CHROME);
      // the cabinet, front to back: its rounded front edge and sides in ivory, a dark seam, then the tube's hood in
      // graphite, ribbed, tapering to the neck
      const shell = [[0.12, 0.034, 5], [0.117, 0.016, 5], [0.108, 0.005, 5], [0.094, 0, 5], [-0.04, 0, 5], [-0.066, 0.004, 5], [-0.078, 0.013, 5]];
      const ring2 = (rows, col, mat) => grid(props, rows.length, 64, (i, j) => { const [z, inset, e] = rows[i], [x, y] = sq(j / 64 * Math.PI * 2, CAB_HW - inset, CAB_HH - inset, e); return headP(x, CY + y, z); }, { col, mat, centre: cen });
      ring2(shell, IVORY, M_PLASTIC);
      ring2([[-0.078, 0.013, 5], [-0.084, 0.028, 5], [-0.098, 0.028, 5]], SEAM, M_MATTE);
      const hood = [[-0.098, 0.028, 5]];
      for (let i = 0; i < 9; i++) {
        const z = -0.11 - i * 0.04, base = 0.04 + i * 0.022, e = 5 - i * 0.18;
        hood.push([z, base, e], [z - 0.012, base - 0.007, e], [z - 0.026, base - 0.007, e], [z - 0.034, base + 0.004, e]);
      }
      hood.push([-0.47, 0.26, 3.3], [-0.5, 0.3, 3], [-0.52, 0.34, 2.6], [-0.53, 0.38, 2.4], [-0.535, 0.41, 2.2]);
      ring2(hood, GRAPHITE, M_PLASTIC);
      // the face: ivory from the cabinet's edge in to the bezel's opening, dished a hair
      grid(props, 3, 64, (i, j) => {
        const a = j / 64 * Math.PI * 2, [ox, oy] = sq(a, CAB_HW - 0.034, CAB_HH - 0.034, 5), [ix, iy] = sq(a, OPEN[0], OPEN[1], 5);
        return i === 0 ? headP(ox, CY + oy, 0.12) : i === 1 ? headP((ox + ix) / 2, (CY + oy + SY + iy) / 2, 0.118) : headP(ix, SY + iy, 0.12);
      }, { col: FACEPLATE, mat: M_PLASTIC, centre: headP(0, CY, -0.3) });
      // the bezel: smoked gloss, sloping in from the opening to the tube's edge
      grid(props, 3, 64, (i, j) => {
        const a = j / 64 * Math.PI * 2, [ox, oy] = sq(a, OPEN[0], OPEN[1], 5), [mx, my] = sq(a, SW / 2 + 0.03, SH / 2 + 0.03, 4.8), [ix, iy] = sq(a, SW / 2 + 0.006, SH / 2 + 0.006, 4.5);
        return i === 0 ? headP(ox, SY + oy, 0.12) : i === 1 ? headP(mx, SY + my, 0.104) : headP(ix, SY + iy, 0.088);
      }, { col: SMOKE, mat: M_GLOSS, centre: headP(0, SY, -0.3) });
      // the polished ring at the bezel's lip
      trim(props, OPEN[0] + 0.004, OPEN[1] + 0.004, 5, SY, 0.121, 0.0075, CHROME, M_POLISH);
      // a chrome flash down each side, like a car's
      for (const s of [-1, 1]) ellipsoid(props, headP(s * (CAB_HW + 0.002), CY + 0.02, 0.02), [[A[0], 0, A[1]], [0, 1, 0], [N[0], 0, N[1]]], [0.006, 0.011, 0.085], 4, 14, CHROME, M_CHROME);

      // the strip under the glass: brushed aluminium, its uv in metres so the brushing runs across it
      const sr = (a, r = 1) => { const [x, y] = sq(a, STRIP_HW * r, STRIP_HH * r, 8); return [x, STRIP_Y + y]; };
      grid(props, 2, 48, (i, j) => { const [x, y] = sr(j / 48 * Math.PI * 2); return headP(x, y, i ? 0.128 : 0.118); }, { col: BRUSHED, mat: M_BRUSHED, centre: headP(0, STRIP_Y, 0), uv: (i, j) => { const [x, y] = sr(j / 48 * Math.PI * 2); return [x, y]; } });
      grid(props, 5, 48, (i, j) => { const [x, y] = sr(j / 48 * Math.PI * 2, 1 - i / 4); return headP(x, y, 0.128); }, { wrap: true, col: BRUSHED, mat: M_BRUSHED, centre: headP(0, STRIP_Y, 0), uv: (i, j) => { const [x, y] = sr(j / 48 * Math.PI * 2, 1 - i / 4); return [x, y]; } });
      // the speaker's slots, on the left
      for (let i = 0; i < 6; i++) { const y = STRIP_Y - 0.035 + i * 0.014; lbox(props, -0.33, -0.08, y - 0.0028, y + 0.0028, 0.1275, 0.1295, SLOT, M_MATTE); }
      // five push buttons, graphite, the first lit along its top while the set is on
      for (let i = 0; i < 5; i++) {
        const x = 0.0 + i * 0.03, pressed = o.pulse && now - o.pulse < 160 && i === 2 ? -0.004 : 0;
        lbox(props, x - 0.011, x + 0.011, STRIP_Y - 0.02, STRIP_Y + 0.016, 0.128, 0.14 + pressed, KEY, M_PLASTIC);
        if (i === 0) lbox(props, x - 0.008, x + 0.008, STRIP_Y + 0.022, STRIP_Y + 0.026, 0.128, 0.1305, GLOW(live), M_LIT);
      }
      // the power lamp
      ellipsoid(props, headP(0.19, STRIP_Y, 0.13), [[A[0], 0, A[1]], [0, 1, 0], [N[0], 0, N[1]]], [0.008, 0.008, 0.005], 4, 10, o.laser != null ? [3, 3, 3] : GLOW(0.4 + 0.6 * live), M_LIT);
      // the knob: a knurled chrome skirt and a polished cap with its pointer
      spin(props, 0.29, STRIP_Y, [[0.128, 0.044], [0.131, 0.044], [0.133, 0.038], [0.136, 0.035], [0.156, 0.033], [0.159, 0.03], [0.1605, 0.022], [0.161, 0]], CHROME, M_CHROME, 48, [0, 1, 0, 1, 1, 0, 0, 0]);
      lbox(props, 0.288, 0.292, STRIP_Y + 0.006, STRIP_Y + 0.026, 0.159, 0.1625, GLOW(live * 0.8), M_LIT);

      // the picture: the phosphor under the glass, a little convex, the canvas on it by where each point lands
      const pr = 10, pc = 48;
      const phos = (i, j) => screenAt(Math.cos(j / pc * Math.PI * 2) * (i / pr), Math.sin(j / pc * Math.PI * 2) * (i / pr), 0.088, 0.024);
      grid(screen, pr + 1, pc, (i, j) => headP(...phos(i, j)), {
        wrap: true, col: [1, 1, 1], mat: M_LIT, centre: headP(0, SY, -0.4),
        uv: (i, j) => { const p = phos(i, j); return [p[0] / SW + 0.5, 0.5 - (p[1] - SY) / SH]; },
      });
      if (pic) pic.paint(now, live, !!o.page, liveAt);
      // the glass over it, its edge tucked under the bezel: a CRT's gentle curve
      grid(glass, pr + 1, pc, (i, j) => headP(...screenAt(Math.cos(j / pc * Math.PI * 2) * (i / pr), Math.sin(j / pc * Math.PI * 2) * (i / pr), 0.09, 0.032, 0.012)), { wrap: true, col: lin('#dff4ff'), mat: M_CRT, centre: headP(0, SY, -0.4) });

      // the turret on top: a polished post and a chrome ball with its lens turned where it looks
      lathe([SY + CAB_TOP - 0.01, SY + CAB_TOP + 0.012, SY + CAB_TOP + 0.02, SY + CAB_TOP + 0.075], [0.07, 0.07, 0.03, 0.024], CHROME, M_POLISH, (x, y, z) => headP(x, y, z - 0.18), 32);
      const tur = headP(0, SY + CAB_TOP + 0.12, -0.18);
      ellipsoid(props, tur, [[1, 0, 0], [0, 1, 0], [0, 0, 1]], [0.06 * h, 0.055 * h, 0.06 * h], 8, 20, CHROME, M_CHROME);
      ring(props, SY + CAB_TOP + 0.12, 0.064, 0.006, SEAM, M_MATTE, (x, y, z) => headP(x, y, z - 0.18));
      const aim = o.aim || W(0, 1.2, 3), d = sub3(aim, tur), dl = len3(d) || 1, f = d.map((c) => c / dl);
      const lens = [tur[0] + f[0] * 0.054 * h, tur[1] + f[1] * 0.054 * h, tur[2] + f[2] * 0.054 * h];
      const s0 = Math.abs(f[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], rx = [f[1] * s0[2] - f[2] * s0[1], f[2] * s0[0] - f[0] * s0[2], f[0] * s0[1] - f[1] * s0[0]], rl = len3(rx), rn = rx.map((c) => c / rl), up = [f[1] * rn[2] - f[2] * rn[1], f[2] * rn[0] - f[0] * rn[2], f[0] * rn[1] - f[1] * rn[0]];
      ellipsoid(props, lens, [rn, up, f], [0.024 * h, 0.024 * h, 0.011 * h], 5, 14, SMOKE, M_GLOSS);
      ellipsoid(props, [lens[0] + f[0] * 0.006, lens[1] + f[1] * 0.006, lens[2] + f[2] * 0.006], [rn, up, f], [0.012 * h, 0.012 * h, 0.005 * h], 4, 10, o.laser != null ? [3, 3, 3] : GLOW(0.25 + 0.6 * live), M_LIT);
      puff(halos, lens, 0.04 + (o.laser != null ? 0.05 : 0), [0.6, 1, 1], (o.laser != null ? 0.5 : 0.12) * live);
      // the screen's own glow on what's in front of it
      glows.push({ p: headP(0, SY, 0.6), c: [0.25 * live, 0.8 * live, 1.0 * live], r: 2.2 });
      puff(halos, headP(0, SY, 0.13), 0.3, [0.4, 0.9, 1], 0.035 * live * (o.page ? 0.6 : 1));
      // the laser: a fan of light from the lens to a line across you, the line itself hot, and the light it throws
      if (o.laser != null) {
        const pw = (x, y) => L.world(Pd[0] + A[0] * x, Pd[1] + A[1] * x, y);
        const a0 = pw(-0.46, o.laser), a1 = pw(0.46, o.laser), n = [N[0], 0.2, N[1]];
        for (const [p, kk] of [[lens, 0.9], [a0, 0.22], [a1, 0.22]]) vtx(halos, p, n, [kk, 0], [0.7, 1, 1], 40);
        for (let i = 0; i <= 10; i++) puff(halos, lerp3(a0, a1, i / 10), 0.035, [0.85, 1, 1], 0.5);
        glows.push({ p: pw(0, o.laser), c: [0.8, 2.2, 2.6], r: 1.8 });
      }
    }
    // the rising: a column of light up out of the pool, and sparks round the set as it opens
    if (k < 1) {
      const fade = 1 - ease((k - 0.75) / 0.25);
      for (let i = 0; i < 10; i++) puff(halos, W(0, (i / 9) * (SY + 0.5) * g, 0), 0.22 + 0.06 * Math.sin(i + T * 6), [0.5, 0.95, 1], 0.14 * fade);
      for (let i = 0; i < 24 && h > 0.01; i++) {
        const a = i * 2.39996 + T * 1.5, rr = 0.6 + 0.1 * Math.sin(i * 7.1 + T * 3);
        puff(halos, headP(Math.cos(a) * rr, CY + Math.sin(i * 3.7) * 0.45, -0.2 + Math.sin(a) * rr * 0.6), 0.02, [0.8, 1, 1], 0.6 * fade);
      }
      glows.push({ p: W(0, 0.6, 0), c: [0.6 * fade, 1.6 * fade, 2 * fade], r: 3 });
    }
    // the pad you stand on to be printed: a ring of light, brighter while it's working
    const pk = live * (o.pad ? 1 : 0.5);
    ring(props, 0.01, 0.42, 0.008, GLOW(0.3 + 0.6 * pk), M_LIT, (x, y, z) => L.world(Pd[0] + x, Pd[1] + z, y));
    ring(props, 0.01, 0.3, 0.004, PALE.map((c) => c * pk * 1.3), M_LIT, (x, y, z) => L.world(Pd[0] + x, Pd[1] + z, y));
    return { props, glass, halos, glows, screen, pic };
  }

  return {
    frame, card, N, A,
    pad: Pd, padLocal: [pdx, pdz],
    // where the camera stands to watch you on the pad (u, v), and the screen's middle
    camAt: K, screen: () => W(0, SY, 0.12 + ZH),
    // a point `d` metres straight out from the glass's middle, level with it (where the eye leans in to use it)
    front: (d) => W(0, SY, 0.12 + ZH + d),
    // a box the walker can't walk into, once it's up ([u0, u1, v0, v1])
    solid: [C[0] - 0.55, C[0] + 0.55, C[1] - 0.55, C[1] + 0.55],
  };
}

// The choices, a tab at a time: a row is a list to step through, or a range with a unit
const TABS = [['body', 'BODY'], ['face', 'FACE'], ['ink', 'INK']];
function rowsOf(tab) {
  // the hair's on the face tab, with the facial hair (David, 2026-11-30)
  const hair = [
    { key: 'hair_color', label: 'Hair colour', values: HAIR_COLORS, sw: ':', hint: 'The colour of your hair.' },
    { key: 'hair_style', label: 'Hair style', values: HAIR_STYLE_NAMES, hint: 'How it is cut and worn.' },
    { key: 'hair_length', label: 'Hair length', values: HAIR_LENGTHS, hint: 'Shaved to very long.' },
  ];
  if (tab === 'face') return [
    { key: 'eye_color', label: 'Eye colour', values: EYE_COLORS, sw: ':', hint: 'The colour of your eyes.' },
    ...hair,
    ...Object.entries(FACE).map(([k, F]) => ({ key: 'face.' + k, label: F.label, values: F.values, sw: k === 'skin' ? 'skin:' : '' })),
    ...Object.entries({ ...FACE_TUNE, ...FACE_PAINT }).map(([k, T]) => ({ key: 'face.' + k, label: T.label, range: [TUNE_MIN, TUNE_MAX, 1], tune: true, hint: `${T.lo} to ${T.hi}` })),
  ];
  if (tab === 'body') return [
    { key: 'sex', label: 'Sex', values: ['male', 'female'], hint: 'Changing it starts you from a default face and hair; change those after.' },
    { key: 'height_cm', label: 'Height', range: [150, 205, 1], show: (v) => { if (!imperialUnits()) return `${Math.round(v)} cm`; const i = Math.round(v / 2.54); return `${Math.floor(i / 12)}′${i % 12}″`; }, hint: 'Hold ← or → to change it faster.' },
    { key: 'weight_kg', label: 'Weight', range: [45, 130, 1], show: (v) => imperialUnits() ? Math.round(v * 2.20462) + ' lb' : Math.round(v) + ' kg', hint: 'Lighter is leaner, heavier is bigger.' },
    ...Object.entries(BODY_TUNE).map(([k, T]) => ({ key: 'shape.' + k, label: T.label, range: [TUNE_MIN, TUNE_MAX, 1], tune: true, hint: `${T.lo} to ${T.hi}` })),
  ];
  return [
    { key: 'ink', label: 'Ink', values: Object.keys(TATTOO_INKS), sw: 'ink:', hint: 'One ink for every tattoo.' },
    ...Object.entries(TATTOO_PLACES).map(([p, T]) => ({ key: 'tat.' + p, label: T.label, values: ['none', ...T.designs], hint: 'A tattoo here, or none.' })),
  ];
}
// printed in underwear, so the screen shows the body you chose and not somebody's clothes (figure.js FIGURE_UNDER_CUTS)
// (and nothing else: `wear` and `gear` as paper-doll.js figureWorn sets them for a body in its briefs, or the figure
// draws the top, shoes and gloves it rolls off your id until the server's worn list replaces them)
// It's the starter set the server puts on a new body (server/engine/new-player.js), drawn through the same
// figureWorn the room uses once you're let go, so the print and the body after it wear the same thing.
const STARTER = {
  male: [{ name: 'boxers', slot: 'legs', layer: 1, worn: true }],
  female: [{ name: 'bra', slot: 'torso', layer: 1, worn: true }, { name: 'panties', slot: 'legs', layer: 1, worn: true }],
};
const UNDIES = [figureWorn(STARTER.male, { sex: 'male' }), figureWorn(STARTER.female, { sex: 'female' })];
// the page, px, laid over the glass
const PAGE = [600, 446];

/**
 * A session at the podium. `model` is podiumModel's; `from` [u, v] where you stood when you used it; `outline` true
 * while the room draws you as a wireframe; `project(p, w, h)` the renderer's; `send(cmd)` types a verb.
 */
export function createPodium({ L, model, mount, project, me, from, outline = true, send, done }) {
  ensureStyles();
  const was = { ...copyLook(me.look), sex: me.sex || 'male' }, draft = { ...copyLook(me.look), sex: me.sex || 'male' };
  const S = { phase: 'step', t0: performance.now(), tab: 'body', sel: 0, pulse: -1, printed: false, kept: false, camK: 0 };
  const at = (now) => (now - S.t0) / 1000;
  const go = (phase, now = performance.now()) => { S.phase = phase; S.t0 = now; };
  const Pd = model.pad, start = from && from.every(Number.isFinite) ? from.slice() : Pd.slice();
  // you face the screen on the pad, and are left facing that way (toward the attendant, past it)
  const F = [-model.N[0], -model.N[1]], faceCam = roomYaw(L, F[0], F[1]);
  const tall = (Number(me.look?.height_cm) || 175) / 100;
  // where you are this frame (u, v): walking from where you used it onto the pad, then on it
  const standAt = (now) => {
    if (S.phase !== 'step') return Pd.slice();
    const k = ease(Math.min(1, at(now) / 1.1));
    return [start[0] + (Pd[0] - start[0]) * k, start[1] + (Pd[1] - start[1]) * k];
  };

  // ── the page ───────────────────────────────────────────────────────────────────────────────────────
  const page = document.createElement('div');
  // hud-keep: the page is the tube's picture, so big screen's allow-list (bigscreen.js) must let it through
  page.className = 'pdm-page hud-keep'; page.style.display = 'none';
  // cut to the tube's own squircle (screenAt's, exponent 4.5), so the corners and the warm-up's flash never reach the
  // bezel. A mask, not clip-path: pdm-on animates clip-path, and a mask applies after the filter's glow
  {
    const N = 96, d = Array.from({ length: N }, (_, i) => { const [x, y] = sq((i / N) * Math.PI * 2, 50, 50, 4.5); return `${i ? 'L' : 'M'}${(50 + x).toFixed(2)} ${(50 - y).toFixed(2)}`; }).join('') + 'Z';
    const url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'><path d='${d}'/></svg>`)}")`;
    page.style.maskImage = page.style.webkitMaskImage = url;
    page.style.maskSize = page.style.webkitMaskSize = '100% 100%';
    page.style.maskRepeat = page.style.webkitMaskRepeat = 'no-repeat';
  }
  page.setAttribute('role', 'dialog'); page.setAttribute('aria-label', 'How other people will see you');
  mount.appendChild(page);
  const valueOf = (r) => { const v = draftGet(draft, r.key); return r.range ? Number(v) || (r.tune ? 0 : r.range[0]) : v; };
  // THE PREVIEW: you as the draft would print you, in a T-pose, shot by the Archideck's studio (card-photo.js
  // archiPhoto, which keeps each shot) a moment after you stop changing things, and shown on the tube as its cut-out
  const preview = { url: null, busy: false, key: '', timer: 0 };
  // what the lens closes on for the line you're on: the whole of you, the head, or one feature of the face
  // (fill: the share of your height in frame; lift: where it's aimed, as a share of your height down from the top)
  function shotFor() {
    // the hair tab: the whole head with room round it, so the hair's outline and length show (David, 2026-11-30)
    // the body: framed on its height, not its armspan, so the T-pose's hands run off the sides and the body fills the
    // tube (the 'full' framing fits the arms and left it small in dead space; David, 2026-12-02)
    if (S.tab !== 'face') return { frame: 'zoom', fill: 1, lift: 0.5 };
    const k = rowsOf('face')[S.sel]?.key || '';
    // the hair: close on the head, aimed a little above the eyes so the crown and the cut fill the frame
    if (/^hair_/.test(k)) return { frame: 'zoom', fill: 0.17, lift: 0.075 };
    if (/eye|brow/.test(k)) return { frame: 'zoom', fill: 0.05, lift: 0.07 };
    if (/nose|bridge/.test(k)) return { frame: 'zoom', fill: 0.06, lift: 0.085 };
    if (/lips|chin|jaw|facial/.test(k)) return { frame: 'zoom', fill: 0.08, lift: 0.105 };
    if (/cheek|hollow/.test(k)) return { frame: 'zoom', fill: 0.08, lift: 0.085 };
    // the whole face, centred: aimed at the eyes' line with the crown and the chin both in
    return { frame: 'zoom', fill: 0.2, lift: 0.095 };
  }
  function wantPreview() {
    const shot = shotFor();
    const key = JSON.stringify([draft, shot]);
    if (key === preview.key) return;
    preview.key = key; preview.busy = true;
    clearTimeout(preview.timer);
    preview.timer = setTimeout(() => {
      const spec = { subject: { kind: 'figure', id: String(me.id) + ':likeness', sex: draft.sex, figure: { ...playerFigure(draft), ...UNDIES[draft.sex === 'female' ? 1 : 0] } },
        pose: { clip: 'tpose', phase: 0.25, mood: 'neutral', moodI: 0, ...shot }, cam: shot.frame === 'zoom' ? { az: 0.12, el: 0.02 } : { az: 0.3, el: 0.04 } };   // (a close-up nearly straight on, so the face sits in the middle)
      import('./card-photo.js').then((m) => m.archiPhoto(spec)).then((res) => {
        if (closed || preview.key !== key) return;
        preview.busy = false;
        if (res?.cut) preview.url = res.cut;
        if (S.phase === 'menu') paint();
      }).catch(() => { preview.busy = false; });
    }, 280);
  }
  function rowHtml(r, i, ch) {
    const v = valueOf(r), on = (i === S.sel ? ' on' : '') + (ch ? ' ch' : '');
    let val;
    if (r.range) {
      const [lo, hi] = r.range, k = (v - lo) / (hi - lo), cells = 24, lit = Math.round(k * cells);
      const bar = Array.from({ length: cells }, (_, j) => `<i${r.tune ? (j === Math.round(cells / 2) ? ' class="mid"' : '') : ''}${j < lit ? ' class="lit"' : ''}></i>`).join('');
      val = `<span class="pdm-bar">${bar}</span><b>${r.show ? r.show(v) : r.tune ? (v > 0 ? '+' + v : v) : v}${r.unit ? ' ' + r.unit : ''}</b>`;
    } else {
      const sw = r.sw != null ? SWATCH[r.sw + v] || SWATCH[v] : null;
      val = `${sw ? `<i class="pdm-sw" style="--sw:${sw}"></i>` : ''}<b>${esc(v == null || v === '' ? 'natural' : label(v))}</b>${r.values ? `<small>${Math.max(0, r.values.indexOf(v)) + 1}/${r.values.length}</small>` : ''}`;
    }
    return `<div class="pdm-row${on}" data-i="${i}"${r.hint ? ` title="${esc(r.hint)}"` : ''}><span class="pdm-l">${esc(r.label)}</span><button type="button" class="pdm-step" data-d="-1" aria-label="Previous">◀</button><span class="pdm-v">${val}</span><button type="button" class="pdm-step" data-d="1" aria-label="Next">▶</button></div>`;
  }
  function paint() {
    wantPreview();
    const rows = rowsOf(S.tab);
    S.sel = Math.max(0, Math.min(rows.length - 1, S.sel));
    const n = draftOrders(draft, was).length;
    // how many changes each tab holds, so you can see where you've been
    const changed = (r) => JSON.stringify(valueOf(r)) !== JSON.stringify(r.range ? (Number(draftGet(was, r.key)) || (r.tune ? 0 : r.range[0])) : draftGet(was, r.key));
    const tabN = (k) => rowsOf(k).filter(changed).length;
    const cur = rows[S.sel];
    const listWas = page.querySelector('.pdm-list')?.scrollTop || 0;
    page.innerHTML = `<div class="pdm-tube">
      <div class="pdm-head"><span class="pdm-title">ARCHITECT - BRAND NEW YOU</span></div>
      <div class="pdm-body">
        <div class="pdm-you"><div class="pdm-fig">${preview.url ? `<img alt="You, as you'll be printed" src="${preview.url}">` : ''}<span class="pdm-wait"${preview.url && !preview.busy ? ' hidden' : ''}>SCANNING</span></div><div class="pdm-cap">AS PRINTED</div></div>
        <div class="pdm-menu">
          <div class="pdm-tabs" role="tablist">${TABS.map(([k, t]) => { const c = tabN(k); return `<button type="button" role="tab" class="pdm-tab${S.tab === k ? ' on' : ''}" aria-selected="${S.tab === k}" data-tab="${k}">${t}${c ? `<sup>${c}</sup>` : ''}</button>`; }).join('')}</div>
          <div class="pdm-list">${rows.map((r, i) => rowHtml(r, i, changed(r))).join('')}</div>
          <div class="pdm-hint">${esc(cur?.hint || '')}</div>
        </div>
      </div>
      <div class="pdm-foot"><span class="pdm-n">${n ? `${n} change${n > 1 ? 's' : ''} to print` : 'no changes yet'}</span>
        <button type="button" class="pdm-keep" data-act="keep">KEEP AS I AM</button><button type="button" class="pdm-go" data-act="print"${n ? '' : ' disabled'}>PRINT ⏎</button></div>
      <div class="pdm-keys">↑↓ pick a line · ←→ change it · Q E switch tab · Esc keep as you are</div>
    </div><i class="pdm-roll" aria-hidden="true"></i><i class="pdm-glare" aria-hidden="true"></i>`;
    const list = page.querySelector('.pdm-list'), on = list.querySelector('.pdm-row.on');
    list.scrollTop = listWas;
    if (on) { const top = on.offsetTop - list.offsetTop, bot = top + on.offsetHeight; if (top < list.scrollTop) list.scrollTop = top; else if (bot > list.scrollTop + list.clientHeight) list.scrollTop = bot - list.clientHeight; }
  }
  function stepRow(i, d) {
    const r = rowsOf(S.tab)[i];
    if (!r) return;
    S.sel = i;   // changing a line picks it, so the lens closes on what you're changing (shotFor)
    if (r.range) {
      const [lo, hi, st] = r.range, v = Math.max(lo, Math.min(hi, valueOf(r) + d * st));
      if (r.tune) { if (r.key.startsWith('shape.')) draftSet(draft, r.key, v); else if (v) draftSet(draft, r.key, v); else delete draft.face[r.key.slice(5)]; } else draft[r.key] = v;
    } else {
      const L2 = r.values, cur = L2.indexOf(draftGet(draft, r.key)), nx = cur < 0 ? (d > 0 ? 0 : L2.length - 1) : (cur + d + L2.length) % L2.length;
      draftSet(draft, r.key, L2[nx]);
      // a new sex starts from that sex's default face and hair; back to your own sex gives your own look back
      if (r.key === 'sex') { if (draft.sex === was.sex) { const keep = draft.sex; Object.assign(draft, copyLook(was)); draft.sex = keep; } else applySexDefault(draft, draft.sex); }
    }
    S.pulse = performance.now(); paint();
  }
  const tabBy = (d) => { const i = TABS.findIndex(([k]) => k === S.tab); S.tab = TABS[(i + d + TABS.length) % TABS.length][0]; S.sel = 0; paint(); };
  function print(keep) {
    if (S.phase !== 'menu') return;
    const cmds = keep ? [] : draftOrders(draft, was);
    // first, so the attendant waits for the print to finish before reacting (plugins/prologue cosmetic.printed)
    send('morphex printing');
    if (!cmds.length) { S.kept = true; Object.assign(draft, copyLook(was)); send('morphex closed'); }
    for (const c of cmds) send(c);
    S.printed = !S.kept;
    // the caller's `me` carries the printed body out, so the room's own copy of you (freelook's pack look) can follow
    if (S.printed) { me.sex = draft.sex; me.look = { ...(me.look || {}), ...copyLook(draft) }; }
    page.style.display = 'none';
    go('sweep');
    // and heard as it's made: the sparkle of a build, falling as the laser sweeps you from your head to your feet
    globalThis.AudioEngine?.playSfx?.(sparkShimmer({ dur: SWEEP_S, rise: 1, gain: 1.1, seed: 4242 }), 0.9);
  }
  page.addEventListener('click', (e) => {
    if (S.phase !== 'menu') return;
    const b = e.target.closest('button'), row = e.target.closest('.pdm-row');
    if (b?.dataset.tab) { S.tab = b.dataset.tab; S.sel = 0; paint(); return; }
    if (b?.dataset.act) { print(b.dataset.act === 'keep'); return; }
    if (row) { const i = +row.dataset.i; if (b?.dataset.d) stepRow(i, +b.dataset.d); else if (i !== S.sel) { S.sel = i; paint(); } }
  });
  // the wheel scrolls the list; it nudges a stat only on the row you've selected, so passing over the sliders changes nothing
  page.addEventListener('wheel', (e) => { const row = e.target.closest('.pdm-row'); if (row && S.phase === 'menu' && +row.dataset.i === S.sel && rowsOf(S.tab)[+row.dataset.i]?.range) { e.preventDefault(); stepRow(+row.dataset.i, e.deltaY < 0 ? 1 : -1); } }, { passive: false });
  // the keys are the screen's while it's up, ahead of the walk's (freelook-view.js listens on the bubble)
  // (keys it took, so only their key-ups are kept from the walk: one held down before you stepped up still lets go)
  const took = new Set();
  const onKey = (e) => {
    if (closed || e.ctrlKey || e.metaKey || e.altKey) return;
    // stepping onto the pad and coming out of the menu, the walk's keys are still the screen's, so you aren't walked off it
    if (S.phase !== 'menu') { if (/^(w|a|s|d|ArrowUp|ArrowDown|ArrowLeft|ArrowRight| )$/i.test(e.key)) { took.add(e.key.toLowerCase()); e.preventDefault(); e.stopPropagation(); } return; }
    if (e.ctrlKey || e.metaKey || e.altKey || e.target?.closest?.('input, textarea, select, [contenteditable="true"]')) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key, rows = rowsOf(S.tab).length;
    let used = true;
    if (k === 'ArrowUp' || k === 'w') { S.sel = (S.sel - 1 + rows) % rows; paint(); }
    else if (k === 'ArrowDown' || k === 's') { S.sel = (S.sel + 1) % rows; paint(); }
    else if (k === 'ArrowLeft' || k === 'a') stepRow(S.sel, -1);
    else if (k === 'ArrowRight' || k === 'd') stepRow(S.sel, 1);
    else if (k === 'q' || (k === 'Tab' && e.shiftKey)) tabBy(-1);
    else if (k === 'e' || k === 'Tab') tabBy(1);
    else if (k === 'Enter') { if (!e.repeat) print(false); }
    else if (k === 'Escape') print(true);
    else used = /^[a-z0-9 ]$/.test(k);   // and nothing else of the walk's while the screen is up

    if (used) { took.add(e.key.toLowerCase()); e.preventDefault(); e.stopPropagation(); }
  };
  const onKeyUp = (e) => { if (took.delete(e.key.toLowerCase())) e.stopPropagation(); };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('keyup', onKeyUp, true);

  // ── the timeline ───────────────────────────────────────────────────────────────────────────────────
  // (the sweep's slow, and the look at what it made held, so the first time you see yourself whole it registers)
  // (at the In Between's pace, cine-cam.js ARRIVAL_PACE, as the rest of its building is)
  // THE PRINT, from the feet up: hands at your sides, you look down and watch your feet and body made over the
  // wireframe (sweep); with the body made you bring both hands up and turn them over as both arms are made together,
  // each from the shoulder down to the fingertips (arms; David 2026-11-30); a look at both (hold); then the terminal's voice, "Modification complete" (said), and you're let go
  // (and the attendant, told by `morphex printed`, reacts). The arms stay wire through the sweep (gl/figure-hd.js uArmK).
  const SWEEP_S = 6.8 * ARRIVAL_PACE, RAISE_S = 1.1, ARM_S = 3.4, HOLD_S = 1.6, SAID_S = 2.2;
  function step(now) {
    const t = at(now);
    if (S.phase === 'step' && t > 1.2) { go('menu', now); paint(); page.style.display = ''; page.classList.remove('pdm-booted'); setTimeout(() => page.classList.add('pdm-booted'), 2200); }
    else if (S.phase === 'sweep' && t > SWEEP_S) go('arms', now);
    else if (S.phase === 'arms' && t > RAISE_S + ARM_S) go('hold', now);
    else if (S.phase === 'hold' && t > HOLD_S) { go('said', now); S.saidFor = speakDone(); }
    else if (S.phase === 'said' && t > (S.saidFor ?? SAID_S)) { send('morphex printed'); go('gone', now); finish(); }
  }
  // the terminal's own voice: a low, breathy, unhurried woman, close on the mic with a little room round her, the
  // pitch falling away at the end as if she's pleased with you (David, 2026-11-30: 'more sexy and cool'),
  // and a small ding when she's done. Returns how long until the ding has rung, in seconds, so the attendant (told by
  // `morphex printed`) answers the moment it does.
  const DING = { id: 'sfx_morphex_ding', name: 'sfx_morphex_ding', category: 'sfx', priority: 8, config: { duration: 1.4, layers: [
    { waveform: 'sine', freq: 1568, adsr: { a: 0.002, d: 1.1, s: 0, r: 0.3 }, gain: 0.32 },
    { waveform: 'sine', freq: 3136, adsr: { a: 0.002, d: 0.45, s: 0, r: 0.2 }, gain: 0.1 },
    { waveform: 'sine', freq: 4310, adsr: { a: 0.001, d: 0.18, s: 0, r: 0.1 }, gain: 0.05 },
  ] } };
  function speakDone() {
    // (just the ding now, no words: the attendant does the talking, David 2026-11-30)
    try { globalThis.AudioEngine?.playSfx?.(DING, 0.7); } catch { /* no sound */ }
    return 0.5;
  }
  // the laser's line on you, metres off the floor, rising from your feet to the top of your head
  const lineAt = (now) => (S.phase === 'sweep' ? -0.08 + ease(at(now) / SWEEP_S) * (tall + 0.16) : null);
  // how far each arm is made, 0 to 1 (left, right)
  const armK = (now) => {
    const t = at(now);
    if (S.phase === 'step' || S.phase === 'menu' || S.phase === 'sweep') return [0, 0];
    if (S.phase === 'arms') { const k = ease((t - RAISE_S) / ARM_S); return [k, k]; }
    return [1, 1];
  };
  const printing = () => S.phase === 'sweep' || S.phase === 'arms';

  // ── the camera: your own eyes, never stood back. Walking onto the pad and choosing, on the screen; printing, down
  // at your own hands and body, following the laser down you; printed, held on the whole of you ──────────────────
  // (the way you face, as a unit [u, v]; your body stands BACK_M behind your eyes, as freelook-view.js FP_BODY has it,
  // so looking down shows your chest, hands and feet rather than the inside of your head)
  const BACK_M = 0.25, EYE_K = 0.93;
  const facing = (now) => {
    // stepping on, your eyes turn as your body does (self: from the way you walk to the screen over the last of the
    // step), so the eye stays BACK_M in front of your shoulders and never swings out to where it sees your cut neck
    if (S.phase === 'step') {
      const d = [Pd[0] - start[0], Pd[1] - start[1]];
      if (Math.hypot(d[0], d[1]) > 0.15) {
        const n = norm2(d), f = norm2(F), w = ease((ease(Math.min(1, at(now) / 1.1)) - 0.55) / 0.45);
        const a0 = Math.atan2(n[1], n[0]), da = ((Math.atan2(f[1], f[0]) - a0) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
        return [Math.cos(a0 + da * w), Math.sin(a0 + da * w)];
      }
    }
    return norm2(F);
  };
  function cam(now) {
    const p = standAt(now), f = facing(now), e = [p[0] + f[0] * BACK_M, p[1] + f[1] * BACK_M];
    let eye = L.world(e[0], e[1], tall * EYE_K);
    let want;
    // choosing, the eye leans down and in until the glass fills the view, square on, so the page is the tube's own
    // picture, scanlines and all (David, 2026-11-30); eased back to your own eyes when you print
    const dt0 = Math.min(0.05, Math.max(0, (now - (S.lkAt ?? now)) / 1000)); S.lkAt = now;
    S.camK += ((S.phase === 'menu' ? 1 : 0) - S.camK) * (1 - Math.exp(-dt0 * 2.6));
    if (S.camK > 0.001) {
      const asp = (mount.clientWidth || 4) / (mount.clientHeight || 3);
      // (fitted to the glass with no margin, so the screen takes as much of the view as it can; the page sits 5 mm proud)
      // (PODIUM_IN brings it closer still: in GLASS the worked-out distance left the set a third of the view, 2026-11-30)
      const PODIUM_IN = 0.5;
      const half = Math.max(SH / 2, SW / 2 / asp), d = half / Math.tan((20 * Math.PI) / 180) * PODIUM_IN + 0.005;
      const to = model.front(d), k = S.camK * S.camK * (3 - 2 * S.camK);
      eye = eye.map((v, i) => v + (to[i] - v) * k);
    }
    // (your right, as a unit [u, v]: the facing turned a quarter clockwise seen from above)
    const rt = [-f[1], f[0]];
    if (S.phase === 'sweep') {
      // down at your feet, the eye climbing with the line as far as your waist
      const laser = lineAt(now) ?? 0, h = Math.max(0, Math.min(0.85, laser));
      want = L.world(e[0] + f[0] * (0.55 - h * 0.2), e[1] + f[1] * (0.55 - h * 0.2), h);
    } else if (S.phase === 'arms' || S.phase === 'hold') {
      // at both hands held up in front of you as they're made; a little lower when they're done
      const sideK = 0;
      const h = S.phase === 'hold' ? 0.95 : 1.05;
      want = L.world(e[0] + f[0] * 0.5 + rt[0] * sideK, e[1] + f[1] * 0.5 + rt[1] * sideK, h);
    } else if (S.phase === 'said' || S.phase === 'gone') want = L.world(e[0] + f[0] * 3, e[1] + f[1] * 3, tall * EYE_K);
    else want = model.screen();
    // (eased, so the head turns to look rather than cutting)
    // (a critically damped spring on the point looked at, on the wall clock, so it's as smooth at 30 fps as at 144)
    const dt = Math.min(0.05, Math.max(0, (now - (S.tgAt ?? now)) / 1000)); S.tgAt = now;
    if (!S.tg) { S.tg = want.slice(); S.tgV = [0, 0, 0]; }
    else { const w = 3.4; for (let i = 0; i < 3; i++) { S.tgV[i] += (w * w * (want[i] - S.tg[i]) - 2 * w * S.tgV[i]) * dt; S.tg[i] += S.tgV[i] * dt; } }
    // (and its lens across for GLASS, which sizes a shot by the width: freelook-view.js owTakeCam)
    const c = look(eye, S.tg, 40), asp = (mount.clientWidth || 4) / (mount.clientHeight || 3);
    c.hfov = 2 * Math.atan(Math.tan((20 * Math.PI) / 180) * asp) * 180 / Math.PI;
    return c;
  }

  // ── you: stepping onto the pad, a wireframe taking the draft, printed by the laser ─────────────────────
  let figDraft = null;
  // (`whole`: seen from behind, third person, so the head's drawn and printed with the rest of you)
  function self(now, { whole = false } = {}) {
    const t = at(now);
    const lookNow = S.phase === 'gone' ? me.look : draft;
    // (printed in what you have on, the In Between's default underwear, so nothing switches in when you're let go;
    // the preview's set only if the server hasn't sent your worn list. Never clothes rolled off your id)
    const w = me.worn?.(), hasWorn = Array.isArray(w) && w.some((x) => x.worn && x.slot);
    // (a new character is always shown in the beginner underwear; only one kept from before wears what it has on)
    const under = !hasWorn || !S.kept, sexNow = S.kept ? was.sex : draft.sex;
    // (a kept body is never printed bare: any slot the starter set covers that has nothing on layer 1 gets the
    // starter piece, as the server's equipDefaultUnderwear puts it on)
    const worn = hasWorn ? [...w, ...STARTER[sexNow === 'female' ? 'female' : 'male'].filter((s) => !w.some((x) => x.worn && x.slot === s.slot && (x.layer ?? 1) === 1))] : null;
    const key = JSON.stringify([lookNow, under, sexNow, worn ? worn.filter((x) => x.worn && x.slot).map((x) => x.slot + x.name) : null]);
    if (figDraft?.key !== key) {
      const f = playerFigure(lookNow) || {};
      figDraft = { key, fig: under ? { ...f, ...UNDIES[draft.sex === 'female' ? 1 : 0] } : Array.isArray(worn) ? { ...f, ...figureWorn(worn, { sex: sexNow === 'female' ? 'female' : 'male', skin: f.skin || null }) } : f };
    }
    // (seen from inside: the head cut off above the neck, as your first-person body is, freelook-view.js FP_BODY.cut)
    // (the wireframe keeps the sex you chose: it's your body, only not yet detailed)
    // (told 'idle', the plain stand with the arms at the sides, so the room's idle planner never picks for you: it
    // put a phone in your hands, and jumped the pose halfway through each change of idle, David 2026-12-01)
    const body = { id: me.id, sculpt: true, sex: S.phase === 'gone' && S.kept ? was.sex : draft.sex, figure: figDraft.fig, pose: 'stand', clip: 'idle', at: Pd.slice(), yaw: faceCam, ...(whole || S.camK > 0.02 ? {} : { noHead: 1.5 }) };
    // (the cut only while the eye is in your head: choosing, it leans out to the screen and would see the neck)
    // (1.5 as freelook-view.js FP_BODY.cut: at 1.4 the cut took the tops of the shoulders, and the arms vanished as you raised them)
    if (S.phase === 'step') {
      const k = ease(Math.min(1, t / 1.1)), p = standAt(now);
      const dir = [Pd[0] - start[0], Pd[1] - start[1]], far = Math.hypot(dir[0], dir[1]) > 0.15, walking = far && k < 0.92;
      // (turned onto the screen over the last of the step, never snapped round)
      const wy = far ? roomYaw(L, dir[0], dir[1]) : faceCam, dy = ((faceCam - wy) % (2 * Math.PI) + 3 * Math.PI) % (2 * Math.PI) - Math.PI;
      Object.assign(body, { at: p, yaw: wy + dy * ease((k - 0.55) / 0.45), ...(walking ? { clip: 'walk' } : {}) });
    }
    // your hands brought up in front of you, palms open, to watch the laser make them
    // hands at your sides while the body's made; brought up once it is, to watch the arms made, then let down
    // both together (actor3d.js armsOver), turning over as they're made; held for the look at them, then let down
    // (each eased in and out by its weight, k, so an arm rises from your side and goes back to it, never jumps)
    const turnPh = (t0) => Math.min(0.999, ease(Math.max(0, t0) / ARM_S) * 0.999);
    const t2 = at(now), up = (x) => ease(x / RAISE_S), down = 1 - ease(t2 / 0.9);
    if (S.phase === 'arms') body.arms = { L: { clip: 'handTurn', phase: turnPh(t2 - RAISE_S * 0.4), k: up(t2) }, R: { clip: 'handTurn', phase: turnPh(t2 - RAISE_S * 0.4), k: up(t2) } };
    else if (S.phase === 'hold') body.arms = { L: { clip: 'handTurn', phase: 0.999 }, R: { clip: 'handTurn', phase: 0.999 } };
    else if (S.phase === 'said' && down > 0) body.arms = { L: { clip: 'handTurn', phase: 0.999, k: down }, R: { clip: 'handTurn', phase: 0.999, k: down } };
    if (outline && (S.phase === 'menu' || S.phase === 'step' || printing())) {
      body.outline = true; body.printUp = true; body.armK = armK(now);
      // (from the feet, made is below the line: 99 all made but what armK holds back, -1 all wire)
      body.printAt = S.phase === 'sweep' ? lineAt(now) : S.phase === 'arms' ? 99 : -1;
    }
    return body;
  }

  // ── the page over the glass ────────────────────────────────────────────────────────────────────────
  function lay() {
    if (S.phase !== 'menu') return;
    const w = mount.clientWidth, hh = mount.clientHeight;
    const q = model.card().map((p) => project(p, w, hh));
    if (!q.every(Boolean)) { page.style.visibility = 'hidden'; return; }
    let pts = q.map((p) => [p.x, p.y]);
    const area = pts.reduce((s, p, i) => { const nx = pts[(i + 1) % 4]; return s + p[0] * nx[1] - nx[0] * p[1]; }, 0);
    if (area < 0) pts = [pts[1], pts[0], pts[3], pts[2]];
    // the page is the tube's picture and never leaves the glass: the camera leans in to make it fill the view
    const [pw, ph] = PAGE;
    if (S.pw !== pw) { S.pw = pw; page.style.width = pw + 'px'; }
    const m = quadMatrix(pw, ph, pts);
    page.style.visibility = m ? '' : 'hidden';
    if (m) page.style.transform = m;
  }

  let closed = false;
  function finish() { if (closed) return; close(); done?.({ at: [Pd[0] + F[0] * 0.25, Pd[1] + F[1] * 0.25], yaw: faceCam }); }
  function close() {
    if (closed) return;
    closed = true;
    clearTimeout(preview.timer);
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('keyup', onKeyUp, true);
    page.remove();
  }
  return {
    get on() { return !closed; },
    get phase() { return S.phase; },
    frame(now) {
      step(now);
      lay();
      const laser = printing() ? (lineAt(now) ?? 1.0) : null, you = L.world(Pd[0], Pd[1], laser ?? tall - 0.1);
      const f = model.frame(now, { rise: 1, aim: you, laser, page: S.phase === 'menu', pulse: S.pulse, pad: true });
      return { cam: cam(now), ...f };
    },
    self,
    // the server's answer to what you printed, as room_people sends it
    looked(l) { if (l) me.look = { ...l }; },
    close,
  };
}
