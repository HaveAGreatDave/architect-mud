// THE RINK LAB: Cluster Puck's players as the close-up figure on the rink's own rig.
//
// A page of the Modelshop (npm run modelshop, then /rink-lab.html), for phase 0 of
// docs/proposals/cluster-puck-players-v2.md. It runs the rink's sim (rink/sim.js) on the page, as a game with its
// director or with one action forced on a man standing still, and draws the man you pick as the close-up figure
// (gl/figure-hd.js) hung on the rig's 21 joints by rink/figure-rig.js, with the rig itself drawn over him as lines:
// so you can see whether the figure lands where the rig puts the man. He wears a plain long sleeve in his club's
// colours; the gear is phase 2. scripts/shapes/rink-figure-rig.mjs gates the sums; this is the picture.
//
// **arena** draws the same world with the shipping arena renderer (gl/arena.js) and its broadcast camera, the
// players as figures there (gl/arena-figures.js, RINK_FIGURES.on) while **figure** is ticked: phase 1.
//
// **reference** stands a 3-D reference from the Reference page (tools/mesh-gen/out, served at /mesh-refs/) beside him,
// scaled to his height and turned the way he faces (**turn** for a mesh that faces another way, **mirror** for one who
// shoots the other way), or over him, so a
// pose can be set against a real player's.
//
// Drag to orbit, wheel to zoom. `?scene=slap&man=3` opens on a scene and a man; `window.__rink` is the page's state.

import { createIce } from '/client/game/js/panels/rink/textures.js';
import { createWorld } from '/client/game/js/panels/rink/sim.js';
import { createDirector, kitFor } from '/client/game/js/panels/rink/director.js';
import { DT, SHOTS } from '/client/game/js/panels/rink/rig.js';
import { kitOf } from '/client/game/js/panels/rink/hud.js';
import { rinkFigureRows, rinkFigureFit, rinkGripHold, onStick, RINK_ROW_FLOATS, RJ, STICK_R } from '/client/game/js/panels/rink/figure-rig.js';
import { HAND_HOLD, forearmTwist } from '/client/game/js/panels/diamond/figure-rig.js';
import { handScaleOf } from '/client/game/js/panels/figure.js';
import { createFigureLayer } from '/client/game/js/panels/gl/figure-hd.js';
import { createArenaRenderer, warmArena } from '/client/game/js/panels/gl/arena.js';
import { RINK_FIGURES, rinkLook } from '/client/game/js/panels/gl/arena-figures.js';
import { createRinkKits } from '/client/game/js/panels/rink/figure-kit.js';
import { figureAhead } from '/client/game/js/panels/figure-ahead.js';
import { handsUniforms, shapeMix } from '/client/game/js/panels/gl/figure-hands.js';
import { HOUSE } from '/client/game/js/panels/gl/house-style.js';
import { parseGLB, parseOBJ } from '/client/shared/glb.js';
import { compileShader } from '/client/game/js/panels/gl/programs.js';
import { buildStick, stickLook, STICK_STRIDE } from '/client/game/js/panels/gl/arena-stick.js';
import { perspective, lookAt, multiply, UP_Z } from '/client/game/js/panels/gl/core/mat4.js';
import { FT_M } from '/client/shared/world-scale.js';

const $ = (id) => document.getElementById(id);
const Q = new URLSearchParams(location.search);

// ── the scenes: a game, or one action forced on a man standing still (as the gate forces them) ──────────────
const SKATER_ACTS = [...Object.keys(SHOTS), 'faceoff', 'celebrate', 'stop', 'shove', 'crosscheck', 'checkHip', 'checkElbow', 'block', 'receive', 'poke', 'hug', 'drink', 'stretch', 'stagger', 'slash', 'taunt', 'punchR', 'punchL', 'jab', 'uppercut', 'hook'];
const GOALIE_ACTS = ['stack', 'bslide', 'rvh', 'cover', 'dive', 'block', 'receive'];
const SCENES = [['game', 'a game'], ['ragdoll', 'knocked flat'], ...SKATER_ACTS.map((a) => [a, `act: ${a}`]), ...GOALIE_ACTS.map((a) => ['g:' + a, `goalie: ${a}`])];
$('scene').innerHTML = SCENES.map(([v, t]) => `<option value="${v}">${t}</option>`).join('');
$('scene').value = Q.get('scene') && SCENES.some(([v]) => v === Q.get('scene')) ? Q.get('scene') : 'game';

let W = null, ice = null, man = null, scene = '', playing = true, acc = 0, arena = null, arenaFor = null;
const grips = new Map();

function setScene(name) {
  scene = name;
  ice = createIce(document);
  W = createWorld(ice, 'rink-lab');
  if (name === 'game') createDirector(W, {});
  // (with no director nobody dresses the clubs, and the arena draws no man without a kit)
  W.kits = W.kits || {};
  W.kits.a = W.kits.a || kitFor(null, 'a'); W.kits.h = W.kits.h || kitFor(null, 'h');
  for (let i = 0; i < 60; i++) W.step(DT);
  const bodies = [...W.bodies()];
  $('man').innerHTML = bodies.map((b, i) => `<option value="${i}">${i} · ${b.kind}${b.num ? ' #' + b.num : ''}${b.name ? ' ' + b.name : ''} (${b.side})</option>`).join('');
  const want = name.startsWith('g:') ? bodies.findIndex((b) => b.kind === 'goalie') : Number(Q.get('man') ?? bodies.findIndex((b) => b.kind === 'skater'));
  $('man').value = String(Math.max(0, Math.min(bodies.length - 1, want)));
  man = bodies[Number($('man').value)];
  grips.clear();
  if (name === 'ragdoll') W.knock(man, [14, 2, 6], [6, 0, 2]);
}
$('scene').onchange = (e) => setScene(e.target.value);
$('man').onchange = (e) => { man = [...W.bodies()][Number(e.target.value)]; };
$('play').onclick = () => { playing = !playing; $('play').textContent = playing ? 'pause' : 'play'; };
$('step').onclick = () => { playing = false; $('play').textContent = 'play'; tick(1 / 30); };

// one step of the scene: a forced action replays on its man, held still in the middle of the ice
function stepScene(dt) {
  if (scene !== 'game' && scene !== 'ragdoll') {
    const act = scene.startsWith('g:') ? scene.slice(2) : scene;
    if (!man.act || man.actT >= 1) W.act(man, act, 0.8, null);
    man.x = 100; man.y = 42; man.h = 0; man.vx = man.vy = 0;
  }
  try { W.step(dt); } catch (e) { console.warn('[rink-lab] the sim threw:', e.message); }
  if (scene === 'ragdoll' && !man.rag && !man.blend && W.t > 6) setScene('ragdoll');
}
function tick(sec) {
  acc += sec * Number($('speed').value);
  let n = 0;
  while (acc >= DT && n++ < 24) { stepScene(DT); acc -= DT; }
  W.alpha = acc / DT;
}

// ── the arena: the shipping renderer on this world (made again when the scene makes a new world) ─────────────
let warming = null;
function arenaFrame(now) {
  document.body.classList.toggle('arena', $('arena').checked);
  if (!$('arena').checked) return false;
  RINK_FIGURES.on = $('showFig').checked ? 1 : 0;
  const cv = $('arenaCv'), hud = $('arenaHud'), dpr = Math.min(2, devicePixelRatio || 1);
  for (const c of [cv, hud]) { const w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } }
  if (arenaFor !== W) {
    if (!warming) warming = warmArena(document).catch(() => null);
    // (a disposed renderer may have let its context go, and a canvas never gives another: a fresh canvas each time)
    if (arena) {
      try { arena.dispose(); } catch { /* gone */ }
      arena = null;
      const fresh = document.createElement('canvas');
      fresh.id = 'arenaCv'; fresh.style.cssText = cv.style.cssText;
      cv.replaceWith(fresh);
    }
    arenaFor = W;
    warming.then(() => { if (arenaFor === W && !arena) arena = createArenaRenderer($('arenaCv'), hud, W, ice); });
  }
  if (arena) arena.render(now);
  return true;
}

// ── the figure: one record a man, his look off his body, his rows off his rig each frame ─────────────────────
// (his look is the arena's: rinkLook dresses him in the kit; a forced action's world has no director, so no club has
// dressed it, and he wears the plain kit)
const lookFor = (b, level) => rinkLook(W, b, level);
function recFor(b, level) {
  const J = W.rigOf(b);
  if (!J || J.length < 18 || !J.slice(0, 18).every((p) => p && p.every(Number.isFinite))) return null;
  const tpl = lookFor(b, level);
  if (!tpl || !figureAhead(tpl.key)) return null;
  const g = grips.get(b) || { L: false, R: false };
  grips.set(b, g);
  const hk = { L: handScaleOf(tpl.key, 1), R: handScaleOf(tpl.key, -1) };
  const rows = rinkFigureRows(J, new Float32Array(RINK_ROW_FLOATS), g, hk), tw = forearmTwist(rows);
  // (J now carries the figure's stick, J.figStick, for the overlay)
  const st = { L: onStick(J, 'L'), R: onStick(J, 'R') };
  const hand = (S) => shapeMix([[st[S] ? HAND_HOLD.bat : HAND_HOLD.free, 1]]);
  return { b, J, ...tpl, kit: kits ? kits.kitFor({ kit: kitOf(W, b) || NO_KIT, num: b.num, name: b.name }) : null, rows, hands: handsUniforms(hand('L'), hand('R'), tw.L, tw.R, st.L ? rinkGripHold(hk.L, g.elL && g.elL.tilt) : null, st.R ? rinkGripHold(hk.R, g.elR && g.elR.tilt) : null), blink: 0, J, st, tw };
}

// ── the picture ──────────────────────────────────────────────────────────────────────────────────────────────
const cv = $('view'), over = $('over'), ctx2 = over.getContext('2d');
const gl = cv.getContext('webgl2', { antialias: true });
const fig = gl ? createFigureLayer(gl) : null;
// his kit painted for the figure (rink/figure-kit.js), on units 2 and 3 while he's drawn
const kits = gl ? createRinkKits(gl) : null, NO_KIT = { jersey: '#2a4b8d', trim: '#e8e8e8', pants: '#16181c' };
if (kits) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, kits.tex); gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, kits.tex); gl.activeTexture(gl.TEXTURE0); }
const cam = { az: -0.6, el: 0.22, dist: 3.4 };
let drag = null;
cv.onpointerdown = (e) => { drag = [e.clientX, e.clientY]; cv.setPointerCapture(e.pointerId); };
cv.onpointermove = (e) => {
  if (!drag) return;
  cam.az -= (e.clientX - drag[0]) * 0.008; cam.el = Math.max(-0.3, Math.min(1.4, cam.el + (e.clientY - drag[1]) * 0.006));
  drag = [e.clientX, e.clientY];
};
cv.onpointerup = () => { drag = null; };
cv.onwheel = (e) => { e.preventDefault(); cam.dist = Math.max($('stickCam').checked ? 0.35 : 1.2, Math.min(30, cam.dist * Math.exp(e.deltaY * 0.001))); };

// ── the reference: one mesh, flat-shaded grey, half see-through over him ─────────────────────────────────
const REF = { prog: null, vao: null, n: 0, h: 1 };
function refProgram() {
  const sh = (type, src) => compileShader(gl, type, src, 'rink-lab reference');
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec3 aP; in vec3 aN; uniform mat4 uVP, uM; out vec3 vN;\nvoid main() { vN = mat3(uM) * aN; gl_Position = uVP * uM * vec4(aP, 1.0); }'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float; in vec3 vN; uniform float uA; uniform vec3 uCol; out vec4 o;\nvoid main() { float l = 0.3 + 0.7 * abs(dot(normalize(vN), normalize(vec3(0.4, -0.6, 0.7)))); o = vec4(uCol * l, uA); }'));
  gl.bindAttribLocation(p, 0, 'aP'); gl.bindAttribLocation(p, 1, 'aN');
  gl.linkProgram(p);
  return p;
}
async function loadRef(name, mesh) {
  REF.n = 0;
  if (!name || !gl) return;
  const res = await fetch('/mesh-refs/' + encodeURIComponent(name) + '/' + encodeURIComponent(mesh));
  const tris = /\.obj$/i.test(mesh) ? parseOBJ(await res.text()) : parseGLB(await res.arrayBuffer());
  // the file's y up to z up, feet on 0 and centred over the origin
  const pts = tris.map(([x, y, z]) => [x, -z, y]), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
  for (const p of pts) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  const n = pts.length - (pts.length % 3), pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
  for (let t = 0; t < n; t += 3) {
    const q = [0, 1, 2].map((k) => [pts[t + k][0] - (lo[0] + hi[0]) / 2, pts[t + k][1] - (lo[1] + hi[1]) / 2, pts[t + k][2] - lo[2]]);
    const u = q[1].map((v, i) => v - q[0][i]), v = q[2].map((x, i) => x - q[0][i]);
    const c = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...c) || 1;
    for (let k = 0; k < 3; k++) { pos.set(q[k], (t + k) * 3); nor.set(c.map((x) => x / l), (t + k) * 3); }
  }
  REF.prog = REF.prog || refProgram();
  REF.vao = REF.vao || gl.createVertexArray();
  gl.bindVertexArray(REF.vao);
  for (const [i, data] of [[0, pos], [1, nor]]) {
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 0, 0);
  }
  gl.bindVertexArray(null);
  REF.n = n; REF.h = hi[2] - lo[2];
}
if (gl) fetch('/api/mesh-refs').then((r) => r.json()).then((list) => {
  $('ref').innerHTML = '<option value="">none</option>' + list.map((r) => `<option value="${r.name}" data-mesh="${r.mesh}">${r.name}</option>`).join('');
  const want = Q.get('ref');
  if (want && list.some((r) => r.name === want)) { $('ref').value = want; $('ref').onchange(); }
}).catch(() => {});
$('ref').onchange = () => { const o = $('ref').selectedOptions[0]; loadRef($('ref').value, o && o.dataset.mesh).catch((e) => console.warn('[rink-lab] reference:', e.message)); };
if (Q.get('turn')) $('refTurn').value = Q.get('turn');
if (Q.get('mirror')) $('refMirror').checked = true;
// beside him (or over him), at his height, turned the way he faces
function drawRef(J) {
  if (!REF.n || !J || !J[RJ.shL] || !J[RJ.head]) return;
  const lx = J[RJ.shL][0] - J[RJ.shR][0], ly = J[RJ.shL][1] - J[RJ.shR][1], ll = Math.hypot(lx, ly) || 1;
  const face = Math.atan2(-lx, ly) + (Number($('refTurn').value) * Math.PI) / 180;
  const tall = (J[RJ.head][2] + 0.45) * FT_M, s = tall / REF.h, c = Math.cos(face) * s, sn = Math.sin(face) * s;
  const over = $('refOver').checked, side = over ? 0 : 1.1;
  const P0 = J[RJ.pelvis], tx = P0[0] * FT_M + (lx / ll) * side, ty = P0[1] * FT_M + (ly / ll) * side;
  const m = $('refMirror').checked ? -1 : 1, M = new Float32Array([c * m, sn * m, 0, 0, -sn, c, 0, 0, 0, 0, s, 0, tx, ty, 0, 1]);
  gl.useProgram(REF.prog);
  gl.uniformMatrix4fv(gl.getUniformLocation(REF.prog, 'uVP'), false, VP);
  gl.uniformMatrix4fv(gl.getUniformLocation(REF.prog, 'uM'), false, M);
  gl.uniform1f(gl.getUniformLocation(REF.prog, 'uA'), over ? 0.45 : 1);
  gl.uniform3f(gl.getUniformLocation(REF.prog, 'uCol'), 0.6, 0.66, 0.74);
  if (over) { gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); }
  gl.bindVertexArray(REF.vao);
  gl.drawArrays(gl.TRIANGLES, 0, REF.n);
  gl.bindVertexArray(null);
  if (over) { gl.disable(gl.BLEND); gl.depthMask(true); }
}

// his stick as the arena draws it round a kitted figure (gl/arena-stick.js): the figure's butt (figureButt) to the
// heel, the blade on the heel-to-toe line, in its own colours; **stick** picks its level, **curve** his curve
const STK = { prog: null, vao: null, buf: null, b: { data: new Float32Array(STICK_STRIDE * 4096), n: 0 } };
function stickProgram() {
  const sh = (type, src) => compileShader(gl, type, src, 'rink-lab stick');
  const p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nin vec3 aP; in vec3 aN; in vec4 aC; uniform mat4 uVP; uniform float uS; out vec3 vN; out vec4 vC; out vec3 vW;\nvoid main() { vN = aN; vC = aC; vW = aP * uS; gl_Position = uVP * vec4(aP * uS, 1.0); }'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, '#version 300 es\nprecision mediump float; in vec3 vN; in vec4 vC; in vec3 vW; uniform vec3 uEye; out vec4 o;\nvoid main() { vec3 n = normalize(vN), l = normalize(vec3(0.4, -0.6, 0.7)), v = normalize(uEye - vW); float d = abs(dot(n, l)), sp = pow(max(0.0, dot(n, normalize(l + v))), 24.0) * 0.25; o = vec4(vC.rgb * (0.38 + 0.62 * d) + sp, 1.0); }'));
  gl.bindAttribLocation(p, 0, 'aP'); gl.bindAttribLocation(p, 1, 'aN'); gl.bindAttribLocation(p, 2, 'aC');
  gl.linkProgram(p);
  return p;
}
function drawStick(r, eye) {
  const J = r.J;
  if (!gl || !J || !J[RJ.heel] || !J[20]) return;
  STK.prog = STK.prog || stickProgram();
  if (!STK.vao) { STK.vao = gl.createVertexArray(); STK.buf = gl.createBuffer(); }
  const lv = $('stickLv').value !== '' ? Number($('stickLv').value) : $('level').value === 'hd' ? 2 : 1;
  const look = stickLook({ name: r.b.name, seed: r.b.seed, hand: r.b.hand, kit: kitOf(W, r.b) }, $('stickCurve').value || null);
  STK.b.n = 0;
  if (!buildStick(STK.b, J.figStick ? J.figStick.butt : J[RJ.butt], J[RJ.heel], J[20], look, lv, { r: STICK_R })) return;
  r.stick = look;
  gl.useProgram(STK.prog);
  gl.uniformMatrix4fv(gl.getUniformLocation(STK.prog, 'uVP'), false, VP);
  gl.uniform1f(gl.getUniformLocation(STK.prog, 'uS'), FT_M);
  gl.uniform3fv(gl.getUniformLocation(STK.prog, 'uEye'), eye);
  gl.bindVertexArray(STK.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, STK.buf); gl.bufferData(gl.ARRAY_BUFFER, STK.b.data.subarray(0, STK.b.n * STICK_STRIDE), gl.DYNAMIC_DRAW);
  const B = STICK_STRIDE * 4;
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, B, 0);
  gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 3, gl.FLOAT, false, B, 12);
  gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.FLOAT, false, B, 24);
  gl.drawArrays(gl.TRIANGLES, 0, STK.b.n);
  gl.bindVertexArray(null);
}

const VP = new Float32Array(16), V = new Float32Array(16), P = new Float32Array(16);
const BONES2 = [[0, 1], [1, 2], [2, 3], [2, 4], [4, 5], [5, 6], [2, 7], [7, 8], [8, 9], [0, 10], [10, 11], [11, 12], [12, 16], [0, 13], [13, 14], [14, 15], [15, 17], [18, 19], [19, 20]];
function frame() {
  const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = over.width = Math.round(w * dpr); cv.height = over.height = Math.round(h * dpr); }
  // (**on the blade** turns the camera round the middle of his blade instead of his pelvis)
  const J0 = W.rigOf(man), onBlade = $('stickCam').checked && J0 && J0[RJ.heel] && J0[20];
  const at = onBlade ? J0[RJ.heel].map((v, i) => ((v + J0[20][i]) / 2) * FT_M) : J0 && J0[RJ.pelvis] ? J0[RJ.pelvis].map((v) => v * FT_M) : [30, 12, 1];
  if (!onBlade) at[2] = Math.max(0.5, at[2]);
  const eye = [at[0] + Math.cos(cam.az) * Math.cos(cam.el) * cam.dist, at[1] + Math.sin(cam.az) * Math.cos(cam.el) * cam.dist, at[2] + Math.sin(cam.el) * cam.dist];
  perspective(0.7, cv.width / cv.height, 0.05, 200, P);
  lookAt(eye, at, UP_Z, V);
  multiply(P, V, VP);

  gl.viewport(0, 0, cv.width, cv.height);
  gl.clearColor(0.78, 0.83, 0.88, 1);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.disable(gl.CULL_FACE);
  const level = $('level').value, who = $('all').checked ? [...W.bodies()] : [man];
  const recs = $('showFig').checked && fig && fig.ready ? who.map((b) => recFor(b, level)).filter(Boolean) : [];
  if (recs.length) {
    const kpx = cv.height / 900;
    fig.ink(VP, recs, (Pg) => {
      gl.uniform2f(Pg.u('uRes'), cv.width, cv.height);
      gl.uniform4f(Pg.u('uInk'), 0.01, HOUSE.px[0] * kpx, HOUSE.px[1] * kpx, 0);
      gl.uniform3fv(Pg.u('uEyeI'), eye);
      gl.uniform1f(Pg.u('uBack'), 0.02);
      gl.uniform3fv(Pg.u('uCol'), HOUSE.ink);
      gl.uniform3f(Pg.u('uKey'), 0, 0, 1);
      gl.uniform1f(Pg.u('uWeigh'), HOUSE.weigh);
    });
    // the barn's light, as gl/arena-ken.js lights Ken: a bank high over him and the bowl's spill all round
    const lamps = new Float32Array(18), lampK = new Float32Array(6);
    lamps.set([at[0] + 1.5, at[1] - 2.5, at[2] + 6], 0); lampK[0] = 1;
    fig.draw(VP, recs, (Pg) => {
      gl.uniform3fv(Pg.u('uEye'), eye);
      gl.uniform3fv(Pg.u('uLampP'), lamps); gl.uniform1fv(Pg.u('uLampK'), lampK); gl.uniform1i(Pg.u('uLampN'), 1);
      gl.uniform3f(Pg.u('uLampC'), 2.4, 2.3, 2.15);
      gl.uniform1i(Pg.u('uWinCount'), 0); gl.uniform1fv(Pg.u('uWinK'), new Float32Array(3));
      gl.uniform4f(Pg.u('uAnnex'), 0, 0, 0, 0);
      gl.uniform1f(Pg.u('uOutZ'), 1e6); gl.uniform3f(Pg.u('uOutRing'), -1e6, 1e6, -1e6);
      gl.uniform3f(Pg.u('uWinC'), 0, 0, 0);
      gl.uniform3f(Pg.u('uAmb'), 0.34, 0.35, 0.38);
      gl.uniform1f(Pg.u('uExpo'), 1.15);
      gl.uniform1f(Pg.u('uComic'), 1);
      gl.uniform2f(Pg.u('uRes'), cv.width, cv.height);
    });
  }

  drawRef(J0);
  if ($('showFig').checked) for (const r of recs) drawStick(r, eye);

  // the rig over him: its bones as lines, the joints as dots, the stick in orange (the figure's, swung out to his
  // reach: figureButt)
  ctx2.clearRect(0, 0, over.width, over.height);
  const proj = (p) => {
    const x = p[0] * FT_M, y = p[1] * FT_M, z = p[2] * FT_M, m = VP, q = m[3] * x + m[7] * y + m[11] * z + m[15];
    if (q <= 0.01) return null;
    return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / q * 0.5 + 0.5) * over.width, (0.5 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / q * 0.5) * over.height];
  };
  // the ice, as a grid of 5 ft
  ctx2.strokeStyle = 'rgba(40,60,90,0.25)'; ctx2.lineWidth = 1;
  const gx = Math.round(at[0] / FT_M / 5) * 5, gy = Math.round(at[1] / FT_M / 5) * 5;
  for (let i = -6; i <= 6; i++) for (const [a, b] of [[[gx + i * 5, gy - 30, 0], [gx + i * 5, gy + 30, 0]], [[gx - 30, gy + i * 5, 0], [gx + 30, gy + i * 5, 0]]]) {
    const A = proj(a), B = proj(b);
    if (A && B) { ctx2.beginPath(); ctx2.moveTo(A[0], A[1]); ctx2.lineTo(B[0], B[1]); ctx2.stroke(); }
  }
  if ($('showRig').checked) for (const b of who) {
    const rc = recs.find((x) => x.b === b), J = rc ? rc.J : W.rigOf(b);
    if (!J) continue;
    for (const [i, j] of BONES2) {
      if (!J[i] || !J[j]) continue;
      const A = proj(i === 18 && J.figStick ? J.figStick.butt : J[i]), B = proj(J[j]);
      if (!A || !B) continue;
      ctx2.strokeStyle = i >= 18 ? '#ff9a3a' : 'rgba(220,40,60,0.85)'; ctx2.lineWidth = 2 * (devicePixelRatio || 1);
      ctx2.beginPath(); ctx2.moveTo(A[0], A[1]); ctx2.lineTo(B[0], B[1]); ctx2.stroke();
    }
    ctx2.fillStyle = '#ffe14a';
    for (let i = 0; i < Math.min(J.length, 21); i++) { const A = J[i] && proj(J[i]); if (A) { ctx2.beginPath(); ctx2.arc(A[0], A[1], 3 * (devicePixelRatio || 1), 0, Math.PI * 2); ctx2.fill(); } }
  }
  const r = recs.find((x) => x.J === W.rigOf(man)) || recs[0];
  const ready = fig?.ready, tpl = lookFor(man, level), built = tpl && figureAhead(tpl.key);
  $('status').textContent = [
    !gl ? 'no WebGL2 here' : !ready ? 'linking the figure shader…' : !built ? 'building his figure…' : `${man.kind} · ${man.act || (man.rag ? 'ragdoll' : 'skating')} · t ${W.t.toFixed(2)}`,
    r ? `stick: L ${r.st.L ? 'on' : 'off'} R ${r.st.R ? 'on' : 'off'} · grip L ${grips.get(man)?.L ? 'turned' : 'plain'} R ${grips.get(man)?.R ? 'turned' : 'plain'} · wrist twist L ${(r.tw.L * 57.3).toFixed(0)}° R ${(r.tw.R * 57.3).toFixed(0)}°` : '',
    r && r.stick ? `his stick: ${r.stick.curve} curve, shoots ${r.stick.hand === 'R' ? 'right' : 'left'}` : '',
  ].join('\n');
}

let last = performance.now();
function loop(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (playing) tick(dt);
  if (!arenaFrame(now)) frame();
  requestAnimationFrame(loop);
}
setScene($('scene').value);
window.__rink = { get W() { return W; }, get man() { return man; }, get arena() { return arena; }, cam, setScene, tick, frame, get ready() { return !!fig?.ready; } };
requestAnimationFrame(loop);
