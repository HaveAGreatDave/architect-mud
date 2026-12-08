// YOUR BODY IN THE PIPE (panels/pipe-slide.js): the close-up figure, your own look in your underwear, lying back feet first
// and seen from your own eyes, drawn by ROOM's renderer (gl/room-renderer.js) into a hidden canvas on a key colour, which the
// slide's shader lays over the tube. The same pipeline the card photographer uses (card-photo.js archiShoot).
//
// The ride moves it by turning whole limbs about their joints on the posed record's bone rows: the legs swing to the
// outer wall and the hands go out to brace in a bend, the knees come up over the bumps, and the arms go up over your head
// for the drop. Lit green from the fluid under you and white as each window passes over.
import { FIGURE_BONES } from './figure.js';

export const KEY_RGB = [255, 0, 255];
const BONE = Object.fromEntries(FIGURE_BONES.map((b, i) => [b[0], i]));
// every bone's joint in the body's rest metres (its parent's joint plus its own offset)
const REST = [];
FIGURE_BONES.forEach(([, parent, off], i) => { const p = parent >= 0 ? REST[parent] : [0, 0, 0]; REST[i] = [p[0] + off[0], p[1] + off[1], p[2] + off[2]]; });
const CHAIN = {
  legL: ['thighL', 'shinL', 'footL', 'toeL'], legR: ['thighR', 'shinR', 'footR', 'toeR'],
  shinL: ['shinL', 'footL', 'toeL'], shinR: ['shinR', 'footR', 'toeR'],
  armL: ['uarmL', 'farmL', 'handL'], armR: ['uarmR', 'farmR', 'handR'],
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// where bone i's joint is, posed
function jointOf(R, i) {
  const o = i * 12, p = REST[i];
  return [R[o] * p[0] + R[o + 1] * p[1] + R[o + 2] * p[2] + R[o + 3], R[o + 4] * p[0] + R[o + 5] * p[1] + R[o + 6] * p[2] + R[o + 7], R[o + 8] * p[0] + R[o + 9] * p[1] + R[o + 10] * p[2] + R[o + 11]];
}
// turn a chain of bones by `ang` about `axis` (a unit vector) through `pivot`
function turn(R, names, pivot, axis, ang) {
  if (!ang) return;
  const c = Math.cos(ang), s = Math.sin(ang), [x, y, z] = axis, C = 1 - c;
  const M = [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
  for (const n of names) {
    const o = BONE[n] * 12;
    if (!(o >= 0)) continue;
    const r = [R[o], R[o + 1], R[o + 2], R[o + 3], R[o + 4], R[o + 5], R[o + 6], R[o + 7], R[o + 8], R[o + 9], R[o + 10], R[o + 11]];
    for (let i = 0; i < 3; i++) {
      for (let j = 0; j < 3; j++) R[o + i * 4 + j] = M[i * 3] * r[j] + M[i * 3 + 1] * r[4 + j] + M[i * 3 + 2] * r[8 + j];
      const t = [r[3] - pivot[0], r[7] - pivot[1], r[11] - pivot[2]];
      R[o + i * 4 + 3] = M[i * 3] * t[0] + M[i * 3 + 1] * t[1] + M[i * 3 + 2] * t[2] + pivot[i];
    }
  }
}
// the sign that makes a small turn of `d` about `axis` move it toward `want`
const toward = (axis, d, want) => (dot(cross(axis, d), want) >= 0 ? 1 : -1);

// A room of the key colour all round, unlit, so whatever isn't you keys out
function keyRoom(mesh, GLOW) {
  const b = mesh.createBatch(64), C = KEY_RGB.map((v) => Math.pow(v / 255, 2.2)), W = 40;
  const quad = (a, bb, c, d, n) => { for (const p of [a, bb, c, a, c, d]) mesh.vtx(b, p, n, [0, 0], C, GLOW); };
  const P = [[-W, -W, -W], [W, -W, -W], [W, W, -W], [-W, W, -W], [-W, -W, W], [W, -W, W], [W, W, W], [-W, W, W]];
  for (const [i, j, k, l, n] of [[0, 1, 2, 3, [0, 0, 1]], [5, 4, 7, 6, [0, 0, -1]], [4, 0, 3, 7, [1, 0, 0]], [1, 5, 6, 2, [-1, 0, 0]], [3, 2, 6, 7, [0, -1, 0]], [4, 5, 1, 0, [0, 1, 0]]]) quad(P[i], P[j], P[k], P[l], n);
  return { solid: b, screen: mesh.createBatch(1), glass: mesh.createBatch(1), view: mesh.createBatch(1), textured: new Map() };
}

// `gl` (gl-core.md phase 6): the slide's own context. The body draws into a target on it and the slide samples `tex`,
// with no copy across contexts; without it, a hidden canvas of its own as before.
export async function createPipeBody({ look, sex, you, width, height, gl = null }) {
  const [{ createRoomRenderer }, people, mesh, kit, { playerFigure }] = await Promise.all([
    import('./gl/room-renderer.js'), import('./gl/room-people.js'), import('./gl/ballpark-mesh.js'), import('./gl/beast-kit.js'), import('../../../shared/player-figure.js'),
  ]);
  // ⚠ ON THE PAGE, OFF THE SCREEN: the renderer sizes its buffer from the canvas's own layout size
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;height:${height}px;pointer-events:none;`;
  document.body.appendChild(canvas);
  const R = (gl && createRoomRenderer(canvas, { quickFigures: true, gl })) || createRoomRenderer(canvas, { quickFigures: true });   // the lit figure's link would stall the GPU through the ride
  const handed = !!R?.gl;
  if (!R) { canvas.remove(); return null; }
  people.preparePeople();
  R.setRoom(keyRoom(mesh, kit.GLOW), () => null);
  const female = sex === 'female';
  // in your underwear: the gantry dresses you after the vat, not before
  const figure = { ...(playerFigure(look || {}) || {}), cut: female ? 'briefs' : 'boxers', gear: false, wear: { shoes: false }, top: [228, 226, 218] };
  const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] };
  // on your back, head toward -z and feet toward +z; the head itself left off, since the camera is in it
  const body = { id: (you || 'you') + ':pipe', at: [0, 0], pose: 'lie', clip: 'lieBack', head: [0, -1], top: 0, sculpt: true, sex: female ? 'female' : 'male', figure, noHead: 1.3 };
  let t = 8000;   // well past the lying clip's blend in, so the first frame is already lying, not climbing into it

  return {
    canvas,
    // on the slide's context: the picture as a texture there (row 0 at the bottom, as the flipped upload was), else null
    handed,
    get tex() { return handed && R.out ? R.out.tex : null; },
    get finished() { return !!R.figuresFinished; },
    // drawn at all: the real body, if only by the quick program while the lit one links (it can take a minute)
    get drawable() { return !!R.figuresDrawable; },
    // One frame. `o` is the ride: sway (-1..1, the bend's way), brace (0..1), knee (0..1), up (0..1, arms over the
    // head), tilt (radians the head is tipped down to look at the feet), fov (vertical, degrees), and the light:
    // window (0..1, a window passing over), green (0..1, the fluid's glow).
    frame(o) {
      t += 16;
      const [rec] = people.figurePeople(L, [body], t, { level: 'hd' });
      if (!rec) return false;
      const Rw = rec.rows;
      const pelvis = jointOf(Rw, BONE.pelvis), neck = jointOf(Rw, BONE.neck);
      const along = norm(sub(pelvis, neck));                          // down the body, head to hips (the clip's knees are up)
      const side = norm(sub(jointOf(Rw, BONE.thighL), jointOf(Rw, BONE.thighR)));   // the body's left
      const up = norm(cross(side, along));                            // out of the chest
      const upW = up[1] >= 0 ? up : mul(up, -1);
      // the legs: out straight first (the lying clip draws the knees up), then swung together toward the outer wall,
      // the knees lifting over the bumps
      for (const k of ['L', 'R']) {
        const hp = jointOf(Rw, BONE['thigh' + k]), kn = jointOf(Rw, BONE['shin' + k]), an = jointOf(Rw, BONE['foot' + k]);
        const dt_ = norm(sub(kn, hp)), ds = norm(sub(an, kn)), ax = cross(ds, dt_), sn = Math.hypot(...ax);
        if (sn > 1e-3) turn(Rw, CHAIN['shin' + k], kn, mul(ax, 1 / sn), Math.atan2(sn, dot(ds, dt_)) * 0.98);
        // and the thigh laid back along the body, so the legs run out ahead of you in the stream
        const hp2 = jointOf(Rw, BONE['thigh' + k]), dl = norm(sub(jointOf(Rw, BONE['shin' + k]), hp2)), ax2 = cross(dl, along), sn2 = Math.hypot(...ax2);
        if (sn2 > 1e-3) turn(Rw, CHAIN['leg' + k], hp2, mul(ax2, 1 / sn2), Math.atan2(sn2, dot(dl, along)) * 0.97);   // flat on the pipe's floor, not propped on the knees
      }
      const way = mul(side, o.sway >= 0 ? 1 : -1);
      for (const k of ['L', 'R']) {
        const hip = jointOf(Rw, BONE['thigh' + k]);
        const legDir = sub(jointOf(Rw, BONE['shin' + k]), hip);
        turn(Rw, CHAIN['leg' + k], hip, upW, Math.abs(o.sway) * 0.32 * toward(upW, legDir, way));
        const lift = o.knee * 0.55, d1 = sub(jointOf(Rw, BONE['shin' + k]), hip);
        turn(Rw, CHAIN['leg' + k], hip, side, lift * toward(side, d1, upW));
        const knee = jointOf(Rw, BONE['shin' + k]), d2 = sub(jointOf(Rw, BONE['foot' + k]), knee);
        turn(Rw, CHAIN['shin' + k], knee, side, lift * 1.6 * toward(side, d2, mul(upW, -1)));
      }
      // the arms: the lying clip holds the forearms up, so first each elbow is let most of the way straight, the hand
      // down by your side in the stream
      for (const k of ['L', 'R']) {
        const sh = jointOf(Rw, BONE['uarm' + k]), el = jointOf(Rw, BONE['farm' + k]), wr = jointOf(Rw, BONE['hand' + k]);
        const du = norm(sub(el, sh)), df = norm(sub(wr, el)), ax = cross(df, du), sn = Math.hypot(...ax);
        if (sn > 1e-3) turn(Rw, ['farm' + k, 'hand' + k], el, mul(ax, 1 / sn), Math.atan2(sn, dot(df, du)) * 0.85);
      }
      // then out to the walls to brace (the outside one furthest), then up over the head for the drop
      for (const k of ['L', 'R']) {
        const sh = jointOf(Rw, BONE['uarm' + k]), d = sub(jointOf(Rw, BONE['farm' + k]), sh);
        const out = mul(side, k === 'L' ? 1 : -1), outside = (k === 'L') === (o.sway >= 0);
        turn(Rw, CHAIN['arm' + k], sh, upW, o.brace * (outside ? 0.9 : 0.5) * toward(upW, d, out));
        if (o.up > 0.01) {
          const d3 = sub(jointOf(Rw, BONE['farm' + k]), sh);
          turn(Rw, CHAIN['arm' + k], sh, side, o.up * 2.6 * toward(side, d3, upW));
        }
      }
      R.setFigures([rec]);
      // the eye: just above where the head would be, tipped down the body toward the feet
      const eye = add(add(neck, mul(upW, 0.34 + (o.lift || 0))), mul(along, 0.1 - (o.lift || 0)));   // `lift`: the head raised off the chest; at 0 the eye's where a lifted head's would be, low over the chest, so you fill the bottom of the view
      const fwd = norm(sub(mul(along, Math.cos(o.tilt)), mul(upW, Math.sin(o.tilt))));
      const yaw = Math.atan2(fwd[0], fwd[2]), pitch = Math.asin(Math.max(-1, Math.min(1, fwd[1])));
      const g = o.green, wv = o.window;
      const lamps = [
        // the fluid's glow, from under and ahead of you
        { p: add(add(pelvis, mul(along, 0.9)), mul(upW, -0.35)), k: 1.2 + 0.8 * g, tint: [0.35, 1, 0.45] },
        // a window passing over
        { p: add(add(pelvis, mul(along, 0.4)), mul(upW, 1.2)), k: 0.25 + 1.4 * wv, tint: [0.85, 0.9, 1] },
      ];
      const light = { lamp: lamps[0].p, lamps, lampOn: true, day: 0.05, sky: [0.3, 0.6, 0.4], rim: 1.1, dof: false,
        win: { p: [-30, 2, 2], n: [1, 0, 0], a: [0, 0, 0.01], b: [0, 0.01, 0] } };
      R.render({ eye, yaw, pitch, fov: o.fov }, light);
      return true;
    },
    dispose() { try { R.dispose?.(); } catch { /* gone */ } if (!handed) canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext(); canvas.remove(); },
  };
}
