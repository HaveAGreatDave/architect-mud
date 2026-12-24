// SPORTS CARD PHOTOS: the man on the card, shot in his own park and printed.
//
// The server draws every card (plugins/cards/sports.js) with an SVG photo, and stamps the photo
// with what a camera needs (`data-photo`: league, name, position, club, pose). This shoots that
// man in GLASS 2, the renderer the broadcasts use, so the card has the face, sweater and number
// he has on the air: Deadball's in the Grandstand's park (gl/ballpark.js), the CPhL's on the
// rink (gl/arena.js). Both key a man's face off his name, so nothing here picks a look.
//
// Then it prints him: the frame is separated into cyan, magenta, yellow and black and each is
// laid down as a rotated dot screen on card stock, a plate a little off register, with paper
// grain. That's what takes the cel render to a card: a picture that was printed, not drawn.
//
// ⚠ ONE SHOT AT A TIME, ONE RENDERER PER LEAGUE, MADE ON THE FIRST CARD. A park is a big build
// (its bowl, its city, its crowd), so it's made once and kept; the shots queue behind it. A
// renderer that won't build (no WebGL2) answers null and the card keeps its SVG.
// ⚠ THE CANVAS IS READ IN THE SAME TASK AS THE DRAW. Neither renderer keeps its drawing buffer
// unless asked (the park is asked; the rink's copy is taken straight after its render).

export const PHOTO_W = 300, PHOTO_H = 360;      // the card's photo window is 100 × 120
const SHOT_K = 2;                               // rendered at twice the print, for the screen

const cache = new Map();                        // key -> Promise<dataURL | null>
let chain = Promise.resolve();

export function photoKey(s) { return [s.league, s.name, s.team, s.pos, s.num, s.art, s.pose].join('|'); }

// The printed photo for a card's `data-photo` spec, as a data URL, or null if it can't be shot.
export function cardPhoto(spec) {
  const key = photoKey(spec);
  let p = cache.get(key);
  if (!p) {
    p = chain = chain.then(() => shoot(spec)).catch((err) => { console.warn('[cards] photo failed:', err?.message || err); return null; });
    cache.set(key, p);
  }
  return p;
}

async function shoot(spec) {
  const raw = spec.league === 'hockey' ? await rinkShot(spec) : await parkShot(spec);
  return raw ? printPhoto(raw, spec) : null;
}

// ── the clubs ──────────────────────────────────────────────────────────────────
// The kit comes off club-crest.js's store, which the broadcasts fill. A tablet opened before any
// broadcast has none, so the card's own club (the server sends it with the spec) goes in beside
// whatever's held, under no revision, so the next payload's stamp still fetches the real set.
async function holdClub(sport, club) {
  if (club?.name) (await import('./club-crest.js')).holdClub(sport, club);
}

// ── Deadball: the Grandstand ───────────────────────────────────────────────────
let park = null;
async function parkRenderer() {
  if (park) return park;
  park = (async () => {
    const { createBallparkRenderer } = await import('./gl/ballpark.js');
    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_W * SHOT_K; canvas.height = PHOTO_H * SHOT_K;
    const R = createBallparkRenderer(canvas, { preserve: true, crowd: 1, ads: ['DEADBALL', 'THE GRANDSTAND', 'DEADBALL', 'SEASON SET'] });
    if (!R) return null;
    // a day game: the card's sky, not the floods
    R.setHour?.(15);
    R.quality.exposure = 0.86;
    return { R, canvas };
  })();
  return park;
}

export const CAM = { dist: 6, headY: 5.45, rise: 0.25, fov: 22, three: 0.38, actPad: 1.22, actFov: 30, dof: 0, debug: false, last: null };
const ACTION_POSE = { swing: 'batLoad', pitch: 'pRelease', catch: 'catcher', field: 'infield', leap: 'outfield' };

async function parkShot(spec) {
  const P = await parkRenderer();
  if (!P) return null;
  const { R, canvas } = P;
  await holdClub('baseball', spec.club);
  const { castOf } = await import('./gl/ballpark.js');
  const { DEG } = await import('./diamond/geo.js');
  const pitcher = spec.pos === 'P';
  const team = spec.team || 'Deadball';
  // his club in the field or at bat, by his trade; the other side wears the house kit
  const p = pitcher
    ? { half: 'top', inning: 1, pitcher: spec.name, fieldingTeam: team, battingTeam: 'Visitors', batter: null, bats: 'R', throws: 'R', basesBefore: [false, false, false] }
    : { half: 'top', inning: 1, batter: spec.name, battingTeam: team, fieldingTeam: 'Home', pitcher: 'Home:P', bats: 'R', throws: 'R', basesBefore: [false, false, false] };
  const cast = castOf(p);
  R.setCast(cast, pitcher ? { home: team, away: 'Visitors' } : { home: 'Home', away: team });
  const man = cast.find((c) => c.id === spec.name);
  if (!man) return null;
  const action = spec.art === 'action';
  // a portrait is posed, standing square to the camera; an action shot is his trade's
  const pose = action ? (ACTION_POSE[spec.pose] || man.pose) : 'stand';
  const { POSES } = await import('./diamond/rig.js');
  const solved = { ...(POSES[pose] || POSES[man.pose])(), at: man.at, yaw: man.yaw, scale: man.scale, mirror: man.mirror };
  R.setPose(man.look.slot, solved);
  while (R.pending() && R.pump(200));
  R.setPose(man.look.slot, solved);
  // the camera. A portrait: at his head, a little off square. An action shot: the whole man,
  // framed on the box round his solved joints (a pose can put him metres off his mark, a pitcher
  // in his stride most of all), from between his chest and where he's looking.
  const s = man.scale || 1, yaw = man.yaw * DEG;
  const gaze = pitcher ? Math.PI : 0;                  // the plate is down -z, the mound up +z
  const turn = ((gaze - yaw + 3 * Math.PI) % (2 * Math.PI)) - Math.PI;
  const az = action ? yaw + turn * 0.35 : yaw + CAM.three;
  let focus, dist;
  if (action) {
    const { solvePose } = await import('./diamond/rig.js');
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const [k, v] of Object.entries(solvePose(solved).J)) {
      if (!Array.isArray(v) || /pole|dir|palm/.test(k)) continue;
      for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], v[i]); hi[i] = Math.max(hi[i], v[i]); }
    }
    hi[1] += 0.55 * s;                                 // the crown of his cap over the head joint
    lo[1] = Math.min(lo[1], man.at[1]);                // and his boots on the ground
    focus = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    // across the frame: the box's width seen from this side, at the photo's aspect
    const across = Math.abs((hi[0] - lo[0]) * Math.cos(az)) + Math.abs((hi[2] - lo[2]) * Math.sin(az));
    const need = Math.max(hi[1] - lo[1], across * PHOTO_H / PHOTO_W) * CAM.actPad;
    dist = need / 2 / Math.tan(CAM.actFov * Math.PI / 360);
  } else {
    focus = [man.at[0], man.at[1] + CAM.headY * s, man.at[2]];
    dist = CAM.dist * s;
  }
  const eye = [focus[0] + Math.sin(az) * dist, focus[1] + (action ? 0.8 : CAM.rise), focus[2] + Math.cos(az) * dist];
  R.render({ eye, at: focus, fov: action ? CAM.actFov : CAM.fov, near: 0.4, dof: CAM.dof, shadow: [focus, 9] });
  if (CAM.debug) CAM.last = copyOf(canvas);
  return copyOf(canvas);
}

// ── Cluster Puck: the rink ─────────────────────────────────────────────────────
export const RINK = { face: 0, three: 0.35, dist: 6, headY: 5.75, goalieY: 4.2, rise: 0.15, fov: 26, actDist: 15, actY: 3, actFov: 30 };
// A pose is an act of the rig's, how far through it the shutter falls, and optionally where the
// camera stands: `turn` swings it round him (toward his stick side), `dist` and `y` move it in.
export const RINK_ACT = {
  shot: { act: 'slap', at: 0.5, turn: 0.9 }, wrist: { act: 'wrist', at: 0.66, turn: 0.4 }, deke: { act: 'toedrag', at: 0.45, turn: 0.9 },
  celebrate: { act: 'celebrate', at: 0.7, turn: 0.6 }, faceoff: { act: 'faceoff', at: 0.5, turn: 0.9 },
  check: { act: 'check', at: 0.55, turn: -1.3, foe: true }, block: { act: 'block', at: 0.5, turn: 0.9 }, poke: { act: 'poke', at: 0.5, turn: 1.2, dist: 18 },
  save: { act: 'butterfly', at: 0.6 }, glove: { act: 'glove', at: 0.5, turn: 0.2, glove: [1.2, 2.2, 5.6] },
  stack: { act: 'stack', at: 0.5, turn: 0.5, dist: 17 }, kick: { act: 'kick', at: 0.5, turn: 0.3, data: 1 },
};
let rink = null;
async function rinkRenderer() {
  if (rink) return rink;
  rink = (async () => {
    const [T, S, A] = await Promise.all([import('./rink/textures.js'), import('./rink/sim.js'), import('./gl/arena.js')]);
    const canvas = document.createElement('canvas');
    canvas.width = PHOTO_W * SHOT_K; canvas.height = PHOTO_H * SHOT_K;
    const ice = T.createIce(document);
    const W = S.createWorld(ice, 'cardshot');
    W.crowd = 0.6;
    const R = A.createArenaRenderer(canvas, null, W, ice);
    if (!R) return null;
    R.quality.dpr = 1;
    return { R, W, canvas };
  })();
  return rink;
}

async function rinkShot(spec) {
  const P = await rinkRenderer();
  if (!P) return null;
  const { R, W, canvas } = P;
  await holdClub('hockey', spec.club);
  const [{ kitFor }, { GOAL_X, MID_Y }, { hash }] = await Promise.all([import('./rink/director.js'), import('./rink/geo.js'), import('./rink/util.js')]);
  const colours = spec.club?.colours || null;
  W.kits.h = kitFor(colours, 'h', spec.team);
  W.kits.a = kitFor(null, 'a');
  const goalie = spec.pos === 'G';
  const man = goalie ? W.goalie.h : W.team.h[0];
  const surname = String(spec.name).split(/\s+/).pop();
  man.name = surname; man.num = spec.num;
  man.faceKey = spec.name;
  // he shoots the way he does on the air (director.js bindName)
  man.hand = hash('hand:' + spec.name) % 5 < 2 ? 'R' : 'L';
  // settle the sheet so every body has joints, then stand him at centre ice, turned to the
  // camera, with everybody else down the far end. A goalie's save is made in his crease: he's
  // shot from the slot with his own net behind him, and everybody else goes the other way.
  for (let i = 0; i < 30; i++) W.step(1 / 60);
  const inNet = goalie && spec.art === 'action';
  const x = inNet ? GOAL_X[1] - 3 : 100, y = inNet ? MID_Y : 30, h = inNet ? Math.PI : RINK.face;
  const pose = spec.art === 'action' ? RINK_ACT[spec.pose] : null;
  // (the same man is shot for every card, so nothing of the last one's pose stays on him)
  man.act = null; man.actT = 0; man.gloveW = 0; man.gloveHold = false; man.gloveTarget = null;
  // the man a check lands on: square in front of him, going over
  const foe = pose?.foe ? W.team.a[0] : null;
  const hold = () => {
    const others = [...W.team.a, ...W.team.h, W.goalie.a, W.goalie.h, ...W.officials, ...W.extras];
    others.forEach((b, i) => { if (b && b !== man && b !== foe) { b.x = (inNet ? 15 : 175) + (i % 4) * 3; b.y = 15 + (i % 9) * 6; } });
    man.x = x; man.y = y; man.vx = 0; man.vy = 0; man.h = h;
    if (foe) { foe.x = x + Math.cos(h) * 3.5; foe.y = y + Math.sin(h) * 3.5; foe.vx = 0; foe.vy = 0; foe.h = h + 2.4; }
  };
  for (let i = 0; i < 4; i++) { hold(); W.step(1 / 60); }
  hold();
  // an action shot catches him mid-move: a slapper at the top of the wind-up, a check as it
  // lands, a goalie down in the butterfly. The act is held there for the render.
  const act = pose;
  // The hands ease toward a pose, so the act is held for a moment first: one step catches them on
  // their way there, with the stick end-on to the lens.
  if (act) {
    W.act(man, act.act, 60, act.data);
    if (act.glove) { man.gloveW = 1; man.gloveHold = true; man.gloveTarget = [x + Math.cos(h) * act.glove[0] - Math.sin(h) * act.glove[1], y + Math.sin(h) * act.glove[0] + Math.cos(h) * act.glove[1], act.glove[2]]; }
    if (foe) { W.act(foe, 'stagger', 60); foe.react = 0.7; }
    for (let i = 0; i < 45; i++) { man.actT = act.at; if (foe) foe.actT = 0.5; W.step(1 / 60); hold(); }
    man.actT = act.at; if (foe) foe.actT = 0.5;
  }
  // the camera: a seat (camera.js seatFrame), which is a free eye; yaw is from +y toward +x
  const action = spec.art === 'action';
  const dist = act?.dist ?? (action ? RINK.actDist : RINK.dist), hy = act?.y ?? (action ? RINK.actY : goalie ? RINK.goalieY : RINK.headY);
  // (a righty is a lefty mirrored, so a turn toward the stick goes the other way round him)
  const az = h + (act?.turn != null ? act.turn * (man.hand === 'R' && !goalie ? -1 : 1) : RINK.three);
  const eye = [x + Math.cos(az) * dist, y + Math.sin(az) * dist, hy + RINK.rise];
  const dx = x - eye[0], dy = y - eye[1];
  R.seat = { eye, mode: 'free', yaw: Math.atan2(dx, dy), pitch: Math.atan2(RINK.rise, Math.hypot(dx, dy)), fov: action ? RINK.actFov : RINK.fov };
  W.cam.mode = 'winner'; W.cam.focus = [x, y];
  R.render(performance.now());
  if (CAM.debug) CAM.last = copyOf(canvas);
  return copyOf(canvas);
}

function copyOf(src) {
  const c = document.createElement('canvas');
  c.width = src.width; c.height = src.height;
  c.getContext('2d').drawImage(src, 0, 0);
  return c;
}

// ── the print ──────────────────────────────────────────────────────────────────
// Four plates on card stock. Each pixel of the print asks, per plate, which dot of that plate's
// rotated screen it's in, how big that dot is (the plate's coverage at the dot's centre, as area),
// and whether it falls inside it; the inks then multiply down onto the paper. The source is
// boosted a little first (contrast and saturation), as a separation for cheap stock is, so the
// dots don't wash the picture out.
const PLATES = [
  { ink: [0, 0.6, 0.86], angle: 15, dx: 0.6, dy: 0 },      // cyan
  { ink: [0.86, 0.12, 0.5], angle: 75, dx: 0, dy: 0.5 },  // magenta
  { ink: [1, 0.88, 0.08], angle: 0, dx: -0.4, dy: 0 },     // yellow
  { ink: [0.11, 0.1, 0.1], angle: 45, dx: 0, dy: 0 },     // black
];
const PAPER = [0.95, 0.92, 0.85];
export const PRINT_TUNE = { cell: 2.4, gain: 1.1, sat: 1.12, grain: 0.03, under: 0.18, screen: 0.5, rink: 1.45 };

export function printPhoto(src, spec = {}) {
  const W = spec.w || PHOTO_W, H = spec.h || PHOTO_H, T = PRINT_TUNE;
  // the source at print size, boosted
  const s = document.createElement('canvas'); s.width = W; s.height = H;
  const sx = s.getContext('2d', { willReadFrequently: true });
  // the rink is lit for broadcast, not for print; it goes up a stop so the ice reads white
  sx.filter = `brightness(${spec.league === 'hockey' ? T.rink : 1}) contrast(${T.gain}) saturate(${T.sat})`;
  sx.drawImage(src, 0, 0, W, H);
  const S = sx.getImageData(0, 0, W, H).data;
  // the separation: CMY from the colour, black taken out of the three as grey-component replacement
  const sep = [new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H), new Float32Array(W * H)];
  for (let i = 0; i < W * H; i++) {
    const c = 1 - S[i * 4] / 255, m = 1 - S[i * 4 + 1] / 255, y = 1 - S[i * 4 + 2] / 255;
    const k = Math.min(c, m, y) * 0.9;
    sep[0][i] = c - k; sep[1][i] = m - k; sep[2][i] = y - k; sep[3][i] = k;
  }
  const at = (pl, x, y) => {
    const xi = Math.max(0, Math.min(W - 1, x | 0)), yi = Math.max(0, Math.min(H - 1, y | 0));
    return sep[pl][yi * W + xi];
  };
  const out = sx.createImageData(W, H), O = out.data;
  const cell = T.cell, rnd = seeded(spec.name || 'card');
  const trig = PLATES.map((p) => [Math.cos(p.angle * Math.PI / 180), Math.sin(p.angle * Math.PI / 180)]);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = PAPER[0], g = PAPER[1], b = PAPER[2];
      for (let pl = 0; pl < 4; pl++) {
        const P = PLATES[pl], [cs, sn] = trig[pl];
        const px = x + 0.5 + P.dx, py = y + 0.5 + P.dy;
        // into the screen's frame, to the dot's centre, and back out to read the plate there
        const u = (px * cs + py * sn) / cell, v = (-px * sn + py * cs) / cell;
        const cu = Math.floor(u) + 0.5, cv = Math.floor(v) + 0.5;
        const ox = (cu * cs - cv * sn) * cell, oy = (cu * sn + cv * cs) * cell;
        const val = at(pl, ox, oy);
        // a dot whose area is the coverage; past half the dots join, which the distance does itself
        const rad = Math.sqrt(val / Math.PI) * 1.02;
        const d = Math.hypot(u - cu, v - cv);
        let cover = Math.max(0, Math.min(1, (rad - d) * cell + 0.5));
        // a little of the plate as a flat tint under the dots, so the shadows hold together
        cover = Math.max(cover, val * T.under);
        if (cover <= 0) continue;
        r *= 1 - cover * (1 - P.ink[0]); g *= 1 - cover * (1 - P.ink[1]); b *= 1 - cover * (1 - P.ink[2]);
      }
      // the screen over the colour it was separated from, on the paper's tint: the dots read
      // as print without washing the picture out
      const k = T.screen, si = (y * W + x) * 4;
      r = r * k + (S[si] / 255) * PAPER[0] * (1 - k);
      g = g * k + (S[si + 1] / 255) * PAPER[1] * (1 - k);
      b = b * k + (S[si + 2] / 255) * PAPER[2] * (1 - k);
      const n = (rnd() - 0.5) * T.grain;
      const o = (y * W + x) * 4;
      O[o] = Math.max(0, Math.min(255, (r + n) * 255));
      O[o + 1] = Math.max(0, Math.min(255, (g + n) * 255));
      O[o + 2] = Math.max(0, Math.min(255, (b + n * 0.8) * 255));
      O[o + 3] = 255;
    }
  }
  sx.filter = 'none';
  sx.putImageData(out, 0, 0);
  return s.toDataURL('image/jpeg', 0.86);
}

function seeded(str) {
  let a = 2166136261;
  for (const ch of String(str)) { a ^= ch.charCodeAt(0); a = Math.imul(a, 16777619); }
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── THE ARCHIDECK: an Architect card's photograph ──────────────────────────────
// The front of an Architect card (plugins/cards renderCard, spec.photo) is its subject shot in ROOM's own renderer
// (gl/room-renderer.js), the close-up figure for a person and the Bestiary's model for an enemy (gl/bestiary.js), in a
// studio: a seamless sweep in the rank's colour and two gelled lamps (client/shared/archideck.js STUDIO). The pose
// and camera were rolled when the card was struck and are only read here, so every copy of a card is one picture.
//
// TWO PASSES, ONE PRINT. The subject is shot on the sweep (the PLATE), then again on a flat unlit key colour, and
// where the second frame isn't the key is the subject's MATTE. The plate is printed (printPhoto's four plates), and
// the CUT-OUT is the same printed pixels through the matte, so the foil on the card can lie behind the subject and
// a big pull can step out over its own frame (archicard.css). The key frame is only ever a matte, never a picture.
// ⚠ COMIC INK ALWAYS. The house's ink is a setting (Settings → Cel Shading); a card is printed in the house style
// whatever the reader has on, so the switch is thrown for the shot and put back in the same task.
export const ARCHI_W = 320, ARCHI_H = 448;      // the card's front is 5:7
const archiCache = new Map();
let archiChain = Promise.resolve();
export const ARCHI_CAM = { pad: 1.28, debug: false, last: null };

/** The printed photograph for an Archideck photo spec: { plate, cut } as data URLs, or null if it can't be shot. */
export function archiPhoto(spec) {
  const key = JSON.stringify(spec);
  let p = archiCache.get(key);
  if (!p) {
    p = archiChain = archiChain.then(() => archiShoot(spec)).catch((err) => { console.warn('[cards] archideck photo failed:', err?.message || err); return null; });
    archiCache.set(key, p);
  }
  return p;
}

let studio = null;
function studioRenderer() {
  studio ??= (async () => {
    const [{ createRoomRenderer }, people, mesh, kit, best, deck, { hostGL }, { readTarget }] = await Promise.all([
      import('./gl/room-renderer.js'), import('./gl/room-people.js'), import('./gl/ballpark-mesh.js'), import('./gl/beast-kit.js'),
      import('./gl/bestiary.js'), import('../../../shared/archideck.js'), import('./gl/core/host.js'), import('./gl/core/present.js'),
    ]);
    // ⚠ ON THE PAGE, OFF THE SCREEN: the renderer sizes its buffer from the canvas's own layout size
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    // (twice the print's size, so the crop that finishes the framing stays sharp)
    canvas.style.cssText = 'position:fixed;left:-10000px;top:0;width:' + ARCHI_W * 2 + 'px;height:' + ARCHI_H * 2 + 'px;pointer-events:none;';
    document.body.appendChild(canvas);
    // ⚠ ON GLASS'S CONTEXT WHEN THERE IS ONE (gl-core.md phase 6): the shot draws into a target there and is read back
    // into `canvas` (a 2-D canvas then) after each render, so the copies below read it as before and no context is made
    const lend = hostGL();
    const R = (lend && createRoomRenderer(canvas, { gl: lend })) || createRoomRenderer(canvas, {});
    if (!R) { canvas.remove(); return null; }
    if (R.gl) { const draw = R.render; R.render = (cam, light) => { const ok = draw(cam, light); if (ok && R.out) readTarget(R.gl, R.out, canvas); return ok; }; }
    return { R, canvas, people, mesh, kit, best, deck };
  })();
  return studio;
}

// The sweep: a floor running back into a cove and up a wall, in one colour, lit (MATTE) for the plate and unlit
// (the beast kit's GLOW) for the key. Sized to the subject so the cove sits just behind it.
function sweepRoom(S, col, floor, size, unlit) {
  const { createBatch, vtx, MAT } = S.mesh;
  const mat = unlit ? S.kit.GLOW : MAT.MATTE;
  const b = createBatch(4096);
  const lin = (c) => c.map((v) => Math.pow(v / 255, 2.2));
  const C = lin(col), F = lin(floor), W = Math.max(6, size * 5), back = -Math.max(1.2, size * 1.1), rCove = Math.max(0.8, size * 0.7), top = Math.max(6, size * 4);
  const quad = (a, bb, c, d, n, k) => { for (const p of [a, bb, c, a, c, d]) vtx(b, p, n, [0, 0], k, mat); };
  // the floor, coming forward past the lens
  const front = Math.max(8, size * 6);
  quad([-W, 0, front], [W, 0, front], [W, 0, back + rCove], [-W, 0, back + rCove], [0, 1, 0], unlit ? C : F);
  // the cove, a quarter round in steps, the floor's colour turning into the wall's
  const N = 10;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI / 2, a1 = ((i + 1) / N) * Math.PI / 2;
    const p = (a) => [back + rCove - Math.sin(a) * rCove, rCove - Math.cos(a) * rCove];
    const [z0, y0] = p(a0), [z1, y1] = p(a1), k = (i + 0.5) / N;
    const n = [0, Math.cos((a0 + a1) / 2), Math.sin((a0 + a1) / 2)];
    const c = unlit ? C : F.map((v, j) => v + (C[j] - v) * k);
    quad([-W, y0, z0], [W, y0, z0], [W, y1, z1], [-W, y1, z1], n, c);
  }
  quad([-W, rCove, back], [W, rCove, back], [W, top, back], [-W, top, back], [0, 0, 1], C);
  return { solid: b, screen: createBatch(1), glass: createBatch(1), view: createBatch(1), textured: new Map() };
}

const KEY_RGB = [255, 0, 255];
async function archiShoot(spec) {
  const S = await studioRenderer();
  if (!S || !spec?.subject) return null;
  const { R, canvas, people, kit, best, deck } = S;
  const subj = spec.subject, pose = spec.pose || {}, cam = spec.cam || {};
  const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] };
  // the subject faces +z toward the lens, turned a little toward the camera's swing
  const yaw = (cam.az || 0) * 0.55 + (cam.turn || 0);
  const beasts = S.mesh.createBatch(8192);
  let recs = [], size = [0.45, 1.8, 0.35, 0];
  const t = Number(pose.t) || 0;
  const faceTo = [Math.sin(yaw), 0, Math.cos(yaw)];
  if (subj.kind === 'figure') {
    const body = { id: subj.id || 'archideck', at: [0, 0], yaw, pose: 'stand', sculpt: true, sex: subj.sex || 'male',
      ...(subj.figure ? { figure: subj.figure } : {}), ...(pose.clip ? { clip: pose.clip, phase: pose.phase ?? 0.5 } : {}),
      mood: { m: pose.mood || 'neutral', i: pose.moodI ?? 0.7 }, gaze: pose.gaze || [0, 0] };
    recs = figureRecs(people, L, body);
    // framed on the height they're drawn at (gl/room-people.js statureOf: a height told, or their build's): 1.8 for the
    // base figure's 1.776 m, hair and all. At one size for everybody a short person's close-up was aimed over their head.
    let crown = 1.776;
    try { crown = people.statureOf?.(body.id, body.sex, subj.figure || null)?.crown || 1.776; } catch { crown = 1.776; }
    size = [0.45, 1.8 * (crown / 1.776), 0.35, 0];
  } else if (subj.kind === 'enemy') {
    const rcp = best.BESTIARY[subj.ref];
    if (!rcp) return null;
    if (rcp.build) {
      const M = kit.beastMesh();
      rcp.build(M, t);
      kit.toBatch(beasts, M, kit.placeAt([0, 0, 0], faceTo));
      size = extentSize(kit.extentOf(M));
    } else if (rcp.figure) {
      const body = { ...best.figureBody(subj.ref, rcp, [0, 0], yaw, t), ...(rcp.clip ? { phase: pose.phase ?? 0.5 } : {}) };
      recs = figureRecs(people, L, body, (rec) => {
        if (rcp.key) rec.key = { ...rec.key, ...rcp.key };
        if (rcp.stretch) best.stretchRows(rec.rows, rcp.stretch);
        if (rcp.gear) { const M = kit.beastMesh(); try { rcp.gear(M, t); } catch (e) { console.warn(subj.ref, e); } kit.toBatch(beasts, M, kit.boneXf(rec.rows)); }
      });
      const h = (rcp.height || 1.78) * (rcp.size || 1);
      size = [0.45 * (rcp.width || 1), h, 0.35, 0];
    }
  } else if (subj.kind === 'cat') {
    const M = kit.beastMesh();
    best.petCat(M, subj.look || {}, t);
    kit.toBatch(beasts, M, kit.placeAt([0, 0, 0], faceTo));
    size = extentSize(kit.extentOf(M));
  } else if (subj.kind === 'item') {
    // a carried thing off gl/item-models.js (the starter gear bag's reveal, panels/gearbag.js)
    const { buildItemModel } = await import('./gl/item-models.js');
    size = buildItemModel(beasts, subj.model);
  }
  // The camera: the framing's share of the subject's height filling the frame, aimed at the middle of that share,
  // swung round and up or down as the card rolled, and the whole width of anything wide kept in.
  // (a 'zoom' names its own share, pose.fill, and is aimed pose.lift of the height down from the top: the likeness screen's close-ups)
  const zoom = pose.frame === 'zoom' && pose.fill > 0;
  const fr = zoom ? { fill: pose.fill } : deck.FRAMING[pose.frame] || deck.FRAMING.full;
  // (the width as the lens sees it: the subject's width across, its depth as far as the camera's swing shows it)
  const az = Math.abs(cam.az || 0) + Math.abs(yaw) * 0.5;
  const base = size[3] || 0, tall = Math.max(0.05, size[1] - base), wide = 2 * (size[0] * Math.abs(Math.cos(az)) + size[2] * Math.abs(Math.sin(az)));
  const fov = cam.fov || 28, aspect = ARCHI_W / ARCHI_H;
  const person = recs.length > 0 && subj.kind !== 'cat';
  const shown = person ? tall * fr.fill : tall;
  const needV = Math.max(shown, (person && pose.frame !== 'full') ? 0 : wide / aspect) * ARCHI_CAM.pad;
  let dist = needV / 2 / Math.tan(fov * Math.PI / 360) + size[2] * 0.6;
  // aimed a little below the middle of what's shown, so the subject stands clear of the name plate
  // (a portrait is cropped at the plate on purpose, so it keeps headroom instead)
  const at = zoom && person ? [0, base + tall * (1 - (pose.lift ?? fr.fill * 0.5)), 0]
    : [0, base + (person ? tall - shown * 0.5 + tall * 0.015 : tall * 0.5) - needV * (person && pose.frame !== 'full' ? -0.04 : 0.1), 0];
  const camYaw = Math.PI + (cam.az || 0), pitch = cam.el || 0;
  const cy = Math.cos(pitch);
  const eye = [at[0] - Math.sin(camYaw) * cy * dist, Math.max(0.05, at[1] - Math.sin(pitch) * dist), at[2] - Math.cos(camYaw) * cy * dist];
  const st = deck.STUDIO[spec.studio?.rank] || deck.STUDIO.common, big = Math.max(tall, wide, 1);
  const lamps = [
    { p: [eye[0] * 0.6 + big * 0.9, Math.max(2.6, big * 1.7), eye[2] * 0.6 + big * 0.3], k: 1.5 * st.keyK, tint: st.key },
    { p: [-eye[0] * 0.5 - big * 0.5, big * 0.8 + 0.5, -Math.max(1.0, big * 0.9)], k: 1.2 * st.backK, tint: st.back },
  ];
  if (spec.studio?.sweep === 'spot') lamps.push({ p: [0, big * 2.6, -Math.max(1, big * 0.8)], k: 0.9, tint: st.back });
  const light = { lamp: lamps[0].p, lamps, lampOn: true, day: 0.15, sky: [0.75, 0.82, 0.95], rim: 1.2, dof: false,
    win: { p: [-30, 2, 2], n: [1, 0, 0], a: [0, 0, 0.01], b: [0, 0.01, 0] } };
  const view = { eye, yaw: camYaw, pitch, fov };
  R.setBeasts(beasts);
  R.setFigures(recs);
  // the plate, on the sweep
  R.setRoom(sweepRoom(S, st.paper, st.floor, big, false), () => null);
  // ⚠ A PERSON WAITS FOR THE FINISHED FIGURE. Until the lit programs link and the faces upload, the figure layer
  // draws a flat stand-in, and a card is printed once: drawn now, it would be a black silhouette for good (in this
  // session's cache). The first card of a session can wait a while for the link; the rest find it done.
  if (recs.length) await figuresFinished(R, view, light);
  const had = globalThis.__houseComic;
  globalThis.__houseComic = true;
  try {
    const keyRoom = sweepRoom(S, KEY_RGB, KEY_RGB, big, true), plateRoom = sweepRoom(S, st.paper, st.floor, big, false);
    // THE FRAMING IS MEASURED, NOT GUESSED. A model's bounds take in fur, halos and a tail the lens hardly sees, so
    // a whole subject is first shot on the key, its matte measured, and the camera moved in and across until what
    // shows fills the frame above the name plate. A portrait (knee, waist) is cropped on purpose and keeps its framing.
    // Up to four looks, none moving in more than 1.8 times: moving in on something with depth grows its near end more than its far one.
    if (!person || pose.frame === 'full') for (let pass = 0; pass < 4; pass++) {
      R.setRoom(keyRoom, () => null);
      R.render(view, light);
      const box = matteBox(canvas);
      if (ARCHI_CAM.debug) (ARCHI_CAM.boxes ||= []).push({ pass, box, at: at.slice(), dist });
      if (box) {
        const tanH = Math.tan(fov * Math.PI / 360);
        const right = [-Math.cos(camYaw), 0, Math.sin(camYaw)];
        const move = (nx, ny, d) => { const h = 2 * d * tanH; for (let i = 0; i < 3; i++) at[i] += right[i] * nx * h * aspect; at[1] -= ny * h; };
        // centre it, at the distance it was shot from
        move((box[0] + box[2]) / 2 - 0.5, (box[1] + box[3]) / 2 - 0.5, dist);
        // in or out until it fills the frame above the plate, then down so it stands clear of it
        // a subject running off an edge measures smaller than it is, so it only ever comes back out
        const off = box[0] <= 0.01 || box[1] <= 0.01 || box[2] >= 0.99 || box[3] >= 0.99;
        let k = Math.max(0.4, Math.min(1.8, Math.min(0.7 / Math.max(0.01, box[2] - box[0]), 0.5 / Math.max(0.01, box[3] - box[1]))));
        if (off) k = Math.min(k, 0.7);
        if (pass && !off && Math.abs(k - 1) < 0.06) break;
        dist /= k;
        move(0, 0.09, dist);
        // ⚠ THE LENS STAYS ABOVE THE FLOOR. Something rat-high wants the camera under it to sit higher in the frame;
        // held at the floor instead, the camera tips down by as much, which puts it where it was meant to go.
        const p0 = view.pitch, cp = Math.cos(p0);
        let ey = at[1] - Math.sin(p0) * dist;
        if (ey < 0.04) { ey = 0.04; view.pitch = Math.asin(Math.max(-0.9, Math.min(0.9, (at[1] - ey) / dist))); }
        view.eye = [at[0] - Math.sin(camYaw) * cp * dist, ey, at[2] - Math.cos(camYaw) * cp * dist];
      }
    }
    R.setRoom(plateRoom, () => null);
    R.render(view, light);
    const plate = copyOf(canvas);
    // the key, for the matte
    R.setRoom(keyRoom, () => null);
    R.render(view, light);
    const key = copyOf(canvas);
    if (ARCHI_CAM.debug) ARCHI_CAM.last = { plate, key };
    globalThis.__houseComic = had;
    // and the crop that finishes the framing: the camera's looks get a deep subject near, never exact
    const crop = !person || pose.frame === 'full' ? cropTo(matteBox(key), key.width, key.height) : null;
    return await printArchi(crop ? cropped(plate, crop) : plate, crop ? cropped(key, crop) : key, spec);
  } finally { globalThis.__houseComic = had; }
}

const FIG_WAIT_MS = 4 * 60 * 1000;
async function figuresFinished(R, view, light) {
  const t0 = performance.now();
  while (!R.figuresFinished && performance.now() - t0 < FIG_WAIT_MS) {
    R.render(view, light);
    await new Promise((res) => setTimeout(res, 300));
  }
}

// A body's record off figurePeople, posed and held. ⚠ figurePeople eases between a person's clips by their id, so a
// person shot once in another pose would come out halfway back to it: the record is asked for twice, the second
// time long after any ease would have finished.
let figClock = 1000;
function figureRecs(people, L, body, after) {
  figClock += 100;
  people.figurePeople(L, [body], figClock, { level: 'hd' });
  const [rec] = people.figurePeople(L, [body], figClock + 30, { level: 'hd' });
  if (!rec) return [];
  after?.(rec);
  return [rec];
}
// How much a pixel is the key, 0..1. The key comes out of the renderer tone mapped and brighter in the middle of
// the frame than at its edges, so it's told by its CHROMA, not its colour: red and blue together, well over green.
// A subject's own magenta would key out too, which is why the key is the one hue nothing in the city is painted.
function keyness(r, g, b) {
  const m = Math.min(r, b) - g - Math.abs(r - b) * 1.2;
  return Math.max(0, Math.min(1, (m - 45) / 50));
}

// The 5:7 rectangle of a frame (w × h) that puts the subject (its matte's box, 0..1) at the card's framing: 58% of
// the height or 80% of the width, its middle at 41% down. Never smaller than half the frame (it'd go soft), and
// moved back inside the frame if it runs off it. Null when there's nothing to frame.
function cropTo(box, w, h) {
  if (!box) return null;
  const aspect = ARCHI_W / ARCHI_H;
  let ch = Math.max((box[3] - box[1]) * h / 0.58, (box[2] - box[0]) * w / 0.8 / aspect);
  ch = Math.max(h * 0.5, Math.min(h, ch));
  const cw = Math.min(w, ch * aspect);
  ch = cw / aspect;
  let x = ((box[0] + box[2]) / 2) * w - cw / 2, y = ((box[1] + box[3]) / 2) * h - ch * 0.41;
  x = Math.max(0, Math.min(w - cw, x)); y = Math.max(0, Math.min(h - ch, y));
  return [x, y, cw, ch];
}
function cropped(src, [x, y, w, h]) {
  const c = document.createElement('canvas'); c.width = Math.round(w); c.height = Math.round(h);
  c.getContext('2d').drawImage(src, x, y, w, h, 0, 0, c.width, c.height);
  return c;
}

// Where the subject is in a key frame, as [x0, y0, x1, y1] in 0..1 of the frame, or null when there's nothing there.
function matteBox(src) {
  const w = 80, h = 112, c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d', { willReadFrequently: true });
  x.drawImage(src, 0, 0, w, h);
  const D = x.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
    const o = (y * w + i) * 4;
    if (keyness(D[o], D[o + 1], D[o + 2]) > 0.5) continue;
    if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y;
  }
  return x1 < 0 ? null : [x0 / w, y0 / h, (x1 + 1) / w, (y1 + 1) / h];
}
const extentSize = ([lo, hi]) => [Math.max(Math.abs(lo[0]), hi[0], 0.03), Math.max(0.03, hi[1]), Math.max(Math.abs(lo[2]), hi[2], 0.03), Math.max(0, lo[1])];

// The print: the plate through printPhoto's four plates at the card's size, and the cut-out as those printed pixels
// where the key frame isn't the key. The matte is softened a pixel at its edge so the cut-out doesn't stair-step.
async function printArchi(plateSrc, keySrc, spec) {
  const W = ARCHI_W, H = ARCHI_H;
  const plateUrl = printPhoto(plateSrc, { name: JSON.stringify(spec.subject).slice(0, 60), w: W, h: H });
  const km = document.createElement('canvas'); km.width = W; km.height = H;
  const kx = km.getContext('2d', { willReadFrequently: true });
  kx.drawImage(keySrc, 0, 0, W, H);
  const K = kx.getImageData(0, 0, W, H).data;
  const alpha = new Float32Array(W * H);
  for (let i = 0; i < W * H; i++) alpha[i] = 1 - keyness(K[i * 4], K[i * 4 + 1], K[i * 4 + 2]);
  const img = await loadImg(plateUrl);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const cx = c.getContext('2d', { willReadFrequently: true });
  cx.drawImage(img, 0, 0, W, H);
  const P = cx.getImageData(0, 0, W, H);
  let any = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let a = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      const xx = Math.max(0, Math.min(W - 1, x + dx)), yy = Math.max(0, Math.min(H - 1, y + dy));
      a += alpha[yy * W + xx];
    }
    const v = Math.round(Math.min(1, (a / 9) * 1.15) * 255);
    P.data[(y * W + x) * 4 + 3] = v;
    any += v > 128 ? 1 : 0;
  }
  cx.putImageData(P, 0, 0);
  // a frame with nothing in it (the subject off the edge, or a renderer that drew nothing) is a failed shot
  if (any < W * H * 0.005) return null;
  return { plate: plateUrl, cut: c.toDataURL('image/png') };
}
const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src; });
