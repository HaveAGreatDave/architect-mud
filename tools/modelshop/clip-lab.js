// THE CLIP LAB (docs/proposals/clip-lab.md): a person's animation edited by hand, as a layer over the clip the game has.
//
// A page of the Modelshop (npm run modelshop, then /clip-lab.html). It plays any clip actor3d.js has on the close-up
// figure in ROOM's renderer. An edit is keyed offsets, moved timing marks and smears (client/shared/clip-layers.js), and
// every change goes straight onto the running clip (actor3d.js actorClipEdit), so the picture is the game's own reading
// of it. Save sends it to PUT /api/actor-clips, which checks it and bakes the library before writing anything
// (scripts/shapes/bake-actor-clips.mjs planClipEdit).
//
// Two times run through this file. `S.p` is where the playhead is in the edited clip, 0 to 1. A key's `t` is the phase of
// the clip underneath, before the marks were moved. `toBase` and `toEdit` go between.
import { createRoomRenderer } from '/client/game/js/panels/gl/room-renderer.js';
import { figurePeople } from '/client/game/js/panels/gl/room-people.js';
import { heldProps } from '/client/game/js/panels/gl/room-held.js';
import { createBatch, vtx, MAT } from '/client/game/js/panels/gl/ballpark-mesh.js';
import { ACTOR_CLIPS, ACTOR_ROOM_CLIPS, ACTOR_BONES, ACTOR_BONE, actorPoseAt, actorPoseJoints, actorClipEdit, actorClipInfo } from '/client/game/js/panels/actor3d.js';
import { FIGURE_BONES } from '/client/game/js/panels/figure.js';
import { MOTION_STYLE } from '/client/game/js/panels/motion-style.js';
import { LAYERS } from '/client/game/js/panels/actor-layers.js';
import { strikeOf, contactPh, strikeStepM, strikePoint, fightClipMs, impactKick } from '/client/game/js/panels/fight-strike.js';
import { POSE_BONES, IK_CHAINS, reach, mirrorSample, limitBreaks } from '/client/shared/pose-keys.js';
import { sampleKeys, offsetsAt, warpOf, legsOf, layClip, checkClipEdit, editBreaks, clipHash, SMEAR_CHAINS, SMEAR_MOST } from '/client/shared/clip-layers.js';

const $ = (id) => document.getElementById(id);
const copy = (v) => JSON.parse(JSON.stringify(v));
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const RIG = { bones: ACTOR_BONES, joints: actorPoseJoints };
const HZ = 12;
const h = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) { if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k === 'class') e.className = v; else e[k] = v; }
  e.append(...kids.filter((x) => x !== null && x !== undefined && x !== false));
  return e;
};

// ── What's open ───────────────────────────────────────────────────────────────────────────────────
const S = { id: '', info: null, doc: null, filed: '', p: 0, playing: false, layer: 0, joint: 'handR', drag: null };
let files = {};                 // the edits on file, by clip
const undo = [], redo = [];
const marksNow = () => ({ ...(S.info?.marks || {}), ...(S.doc?.marks || {}) });
const warp = () => warpOf(S.info?.marks, S.doc?.marks);
const toBase = (p) => warp()?.to(p) ?? p;
const toEdit = (t) => warp()?.inv(t) ?? t;
const durS = () => S.info?.walk ? S.info.dur0 : S.doc?.dur || S.info?.dur0 || 1;
const layer = () => S.doc?.layers?.[S.layer] || null;
const blank = (id, info) => ({ id, rig: 'person', base: id, loop: !(info.once || info.marks), ...(info.marks ? { toon: 0.4 } : {}), layers: [], marks: {}, smears: [] });
const whole = (d, id, info) => ({ ...blank(id, info), toon: undefined, ...copy(d), layers: copy(d.layers || []), marks: copy(d.marks || {}), smears: copy(d.smears || []), loop: !!d.loop });
// the edit as it's saved and checked: nothing empty in it
function trimmed() {
  const d = copy(S.doc);
  d.layers = d.layers.filter((l) => l.keys.length);
  for (const [k, v] of Object.entries(d.marks)) if (Math.abs(v - S.info.marks[k]) < 5e-4) delete d.marks[k];
  for (const k of ['layers', 'smears']) if (!d[k].length) delete d[k];
  if (!Object.keys(d.marks).length) delete d.marks;
  if (!d.loop) delete d.loop;
  if (d.dur === undefined || Math.abs(d.dur - S.info.dur0) < 1e-6) delete d.dur;
  if (!d.layers && !d.marks && !d.smears && d.dur === undefined) delete d.toon;
  return d;
}
const changed = () => JSON.stringify(trimmed()) !== S.filed;
function apply() { actorClipEdit(S.id, $('bare').checked ? null : S.doc); trailOf.key = ''; }

function open(id) {
  const info = actorClipInfo(id);
  if (!info) { say(`no clip called ${id}`, 'bad'); return; }
  if (S.id) actorClipEdit(S.id, files[S.id] || null);   // the one we're leaving goes back to what's on file
  actorClipEdit(id, null);
  S.id = id; S.info = actorClipInfo(id);
  S.doc = files[id] ? whole(files[id], id, S.info) : blank(id, S.info);
  S.filed = JSON.stringify(trimmed());
  S.p = 0; S.layer = 0; undo.length = redo.length = 0;
  if (S.info.walk && /thigh|shin|foot|toe|pelvis/.test(S.joint)) S.joint = 'chest';
  $('find').value = id;
  $('dummyBox').style.display = strikeOf(id) ? '' : 'none';
  const url = new URL(location.href); url.searchParams.set('clip', id); history.replaceState(null, '', url);
  apply(); refresh();
  if (files[id]?.baseHash && files[id].baseHash !== clipHash(S.info.raw)) say('the clip under this edit has changed since it was saved: look it over', 'warn');
  else say('');
}

// ── Edits ─────────────────────────────────────────────────────────────────────────────────────────
const checkpoint = () => { undo.push(JSON.stringify(S.doc)); if (undo.length > 200) undo.shift(); redo.length = 0; };
function step(from, to) { if (!from.length) return; to.push(JSON.stringify(S.doc)); S.doc = JSON.parse(from.pop()); S.layer = Math.min(S.layer, Math.max(0, S.doc.layers.length - 1)); apply(); refresh(); }
const keyAt = (l = layer(), q = toBase(S.p)) => (l?.keys || []).find((k) => Math.abs(k.t - q) < 0.006) || null;
// one layer's offsets at a phase of the clip underneath, at full weight: what a key there would hold
const sampleOf = (l, q) => (l ? offsetsAt({ loop: S.doc.loop, layers: [{ ...l, weight: 1 }] }, q) : { bones: {}, root: [0, 0, 0], feet: { L: [0, 0, 0], R: [0, 0, 0] } });
// Change the pose at the playhead: `fn(sample)` changes it in place. It goes in the key there, made if there isn't one. A
// clip that doesn't loop gets a bare key at each end first, so a change in the middle eases in from the clip and back.
function edit(fn) {
  if (!S.doc.layers.length) S.doc.layers.push({ name: 'edit', weight: 1, keys: [] });
  const l = layer(), q = Math.round(toBase(S.p) * 1000) / 1000;
  if (!l.keys.length && !S.doc.loop) for (const t of [0, 1]) if (Math.abs(t - q) > 0.006) l.keys.push({ t });
  let k = keyAt(l, q);
  const s = sampleOf(l, k ? k.t : q);
  fn(s);
  if (!k) { k = { t: S.doc.loop ? Math.min(q, 0.999) : q }; l.keys.push(k); l.keys.sort((a, b) => a.t - b.t); }
  k.bones = s.bones; k.root = s.root; k.feet = s.feet;
  if (!k.root.some((x) => x)) delete k.root;
  for (const f of ['L', 'R']) if (!k.feet[f]?.some((x) => x)) delete k.feet[f];
  if (!Object.keys(k.feet).length) delete k.feet;
  apply();
}
const act = (fn) => () => { checkpoint(); fn(); apply(); refresh(); };

async function save() {
  const doc = trimmed(), empty = !doc.layers && !doc.marks && !doc.smears && doc.dur === undefined && doc.toon === undefined;
  if (!empty) doc.baseHash = clipHash(S.info.raw);
  const r = await fetch('/api/actor-clips', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ doc }) }).catch(() => null);
  const b = await r?.json().catch(() => null);
  if (!r?.ok) { say(b?.errors?.join(' · ') || b?.error || 'not saved: is the Modelshop still running?', 'bad'); return false; }
  if (empty) delete files[S.id]; else files[S.id] = doc;
  const { baseHash, ...rest } = doc;
  S.doc.baseHash = baseHash;
  S.filed = JSON.stringify(trimmed());
  say(empty ? 'saved: this clip is as the code has it' : `saved to content/actor_clips/${b.file}`, 'good');
  refresh(false);
  return true;
}
let said = '';
function say(t, cls = '') { said = t; $('status').textContent = t; $('status').className = cls; }

// ── The picture ───────────────────────────────────────────────────────────────────────────────────
const view = $('view'), over = $('over');
const R = createRoomRenderer(view, {});
if (!R) { say('no WebGL2 here', 'bad'); throw new Error('no WebGL2'); }
const L = { world: (u, v, y) => [u, y, v], r: [1, 0, 0], f: [0, 0, 1] };
{
  const b = createBatch(64), quad = (p, n, c) => { for (const i of [0, 1, 2, 0, 2, 3]) vtx(b, p[i], n, [0, 0], c, MAT.MATTE); };
  quad([[-6, 0, -4], [6, 0, -4], [6, 0, 7], [-6, 0, 7]], [0, 1, 0], [0.42, 0.41, 0.4]);
  quad([[-6, 0, -4], [-6, 3, -4], [6, 3, -4], [6, 0, -4]], [0, 0, 1], [0.5, 0.52, 0.56]);
  quad([[-6, 0, 7], [-6, 3, 7], [-6, 3, -4], [-6, 0, -4]], [1, 0, 0], [0.5, 0.52, 0.56]);
  quad([[6, 0, -4], [6, 3, -4], [6, 3, 7], [6, 0, 7]], [-1, 0, 0], [0.5, 0.52, 0.56]);
  quad([[6, 0, 7], [6, 3, 7], [-6, 3, 7], [-6, 0, 7]], [0, 0, -1], [0.5, 0.52, 0.56]);
  R.setRoom({ solid: b, screen: createBatch(1), glass: createBatch(1), view: createBatch(1), textured: new Map() }, () => null);
}
const cam = { yaw: Math.PI + 0.75, pitch: -0.08, dist: 4, fov: 38, at: [0, 0.95, 0.4] };
const eyeOf = () => { const c = Math.cos(cam.pitch); return [cam.at[0] - Math.sin(cam.yaw) * c * cam.dist, cam.at[1] - Math.sin(cam.pitch) * cam.dist, cam.at[2] - Math.cos(cam.yaw) * c * cam.dist]; };
const basis = () => { const c = Math.cos(cam.pitch), f = [Math.sin(cam.yaw) * c, Math.sin(cam.pitch), Math.cos(cam.yaw) * c], r = [-Math.cos(cam.yaw), 0, Math.sin(cam.yaw)]; return { f, r, u: [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]] }; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = () => over.clientHeight / 2 / Math.tan((cam.fov * Math.PI) / 360);
function project(w) {
  const { f, r, u } = basis(), e = eyeOf(), d = [w[0] - e[0], w[1] - e[1], w[2] - e[2]], z = dot(d, f);
  return z < 0.05 ? null : [over.clientWidth / 2 + (dot(d, r) / z) * scale(), over.clientHeight / 2 - (dot(d, u) / z) * scale(), z];
}
// a pixel's move, as a move in the plane facing the camera through something `z` metres off
const unproject = (dx, dy, z) => { const { r, u } = basis(), k = z / scale(); return [0, 1, 2].map((j) => (r[j] * dx - u[j] * dy) * k); };

const asGame = () => $('game').checked && (S.playing || $('gameStill').checked);
let settled = {}, recs = [], bodies = [];
// where the clip is at a phase, as the game reads it: a fight's on twos with its contact held (fightClipMs)
function gamePhase(p) {
  if (!strikeOf(S.id)) return p;
  const ms = durS() * 1000, c = contactPh(S.id);
  return Math.min(0.999, fightClipMs(p * ms, c === null ? null : c * ms, S.id) / ms);
}
function cast() {
  const who = $('who').value, look = who ? settled : {}, game = asGame(), p = game ? gamePhase(S.p) : S.p;
  // (everybody's legs at the skeleton's own length, so a handle is where its joint is drawn)
  const me = { id: who || 'lab-0-0', sculpt: true, sex: 'male', pose: 'stand', legLen: 1, torsoLen: 1, ...look, clip: S.id, phase: p, at: [0, 0], yaw: 0, ...(S.playing && !cast.jump ? {} : { snap: true }) };
  cast.jump = false;
  const out = [me], st = strikeOf(S.id);
  if (st && $('dummy').checked) {
    const D = clamp(+$('dist').value || 1.3, 0.6, 3), cp = contactPh(S.id), tau = (p - cp) * durS(), part = st.part;
    if (game) {
      const w = strikePoint([0, 0], [0, D, 0], 1.75, part, 1);
      me.at = [0, strikeStepM(S.id, p, D, part)];
      me.strike = { w: [w[0], w[2], w[1]], clip: S.id, ph: p };
    }
    out.push({ id: 'lab-0-1', sculpt: true, sex: 'male', pose: 'stand', at: [0, D], yaw: Math.PI, clip: 'threat', phase: (performance.now() / 2400) % 1, ...(game && tau >= 0 && impactKick(tau) ? { impact: { dir: [0, 0.1, 1], part, k: 1, tau } } : {}) });
  }
  return out;
}
// each bone's joint in the room, off the bones it was drawn with
const BIND = [];
FIGURE_BONES.forEach(([, p, o], i) => { BIND[i] = p < 0 ? o.slice() : [0, 1, 2].map((j) => BIND[p][j] + o[j]); });
function jointsOf(rec) {
  return Object.fromEntries(ACTOR_BONES.map((n, i) => [n, [0, 1, 2].map((r) => { const o = i * 12 + r * 4; return rec.rows[o] * BIND[i][0] + rec.rows[o + 1] * BIND[i][1] + rec.rows[o + 2] * BIND[i][2] + rec.rows[o + 3]; })]));
}
function draw(now) {
  const t = now / 1000, game = asGame();
  // the comic look always; the game's comic timing, its layers and its drawings only when that's what's asked for
  globalThis.__houseComic = true;
  MOTION_STYLE.on = game; MOTION_STYLE.step = S.playing && !strikeOf(S.id) ? HZ : 0;
  LAYERS.on = game && S.playing;
  bodies = cast();
  recs = figurePeople(L, bodies, t, { level: 'hd' });
  R.setFigures(recs);
  R.setProps(heldProps(createBatch(512), bodies, recs));
  R.render({ eye: eyeOf(), yaw: cam.yaw, pitch: cam.pitch, fov: cam.fov }, { lamp: [1.6, 2.7, 2.4], lampOn: true, day: 1, sky: [0.75, 0.82, 0.95], win: { p: [-3.2, 1.5, 1.0], n: [1, 0, 0], a: [0, 0, 1.6], b: [0, 1.3, 0] } });
  drawOver();
  drawTime();
}

// ── Handles, onion skins and the trail ────────────────────────────────────────────────────────────
const PARENT = Object.fromEntries(FIGURE_BONES.map(([n, p]) => [n, p < 0 ? null : FIGURE_BONES[p][0]]));
const legFree = (s) => !legsOf(S.doc).hold.includes(s);
// what can be taken hold of: a walk's legs are the gait's, and a planted leg is moved by its foot or its hips
const grabs = () => ACTOR_BONES.filter((n) => {
  const leg = /^(thigh|shin|foot|toe)([LR])$/.exec(n);
  if (S.info?.walk) return !leg && n !== 'pelvis';
  return !leg || leg[1] === 'foot' || (leg[1] === 'shin' && legFree(leg[2]));
});
const EASY = { handL: 5, handR: 5, footL: 5, footR: 5, head: 5, pelvis: 5 };
// A pose's joints where the figure's drawn: its own frame onto the picture's, by the pelvis they share
function placed(pose, J0, pose0) {
  const a = actorPoseJoints(pose), c = actorPoseJoints(pose0)[0], k = Math.hypot(recs[0].rows[0], recs[0].rows[4], recs[0].rows[8]), o = J0.pelvis;
  return Object.fromEntries(ACTOR_BONES.map((n, i) => [n, [0, 1, 2].map((j) => o[j] + k * (a[i][j] - c[j]))]));
}
function trailOf(joint, J0, pose0) {
  const key = [joint, S.id, durS(), JSON.stringify(cam.at), J0.pelvis.map((x) => x.toFixed(3)).join()].join('|');
  if (trailOf.key !== key) {
    const n = Math.max(6, Math.min(72, Math.round(durS() * HZ)));
    trailOf.fine = Array.from({ length: 97 }, (_, i) => placed(actorPoseAt(S.id, Math.min(0.9999, i / 96)), J0, pose0)[joint]);
    const c = marksNow().contact ?? 0, first = c - Math.floor(c * durS() * HZ) / (durS() * HZ);
    trailOf.dots = Array.from({ length: n }, (_, i) => first + i / (durS() * HZ)).filter((p) => p < 1).map((p) => placed(actorPoseAt(S.id, p), J0, pose0)[joint]);
    trailOf.key = key;
  }
  return trailOf;
}
function drawOver() {
  const dpr = Math.min(2, devicePixelRatio || 1), W = over.clientWidth, H = over.clientHeight, g = over.getContext('2d');
  if (over.width !== Math.round(W * dpr) || over.height !== Math.round(H * dpr)) { over.width = Math.round(W * dpr); over.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (!recs[0] || S.playing) return;
  const J = jointsOf(recs[0]), pose0 = actorPoseAt(S.id, Math.min(0.9999, S.p));
  const path = (pts, col, lw) => { g.beginPath(); let on = false; for (const w of pts) { const s = project(w); if (!s) { on = false; continue; } if (on) g.lineTo(s[0], s[1]); else g.moveTo(s[0], s[1]); on = true; } g.strokeStyle = col; g.lineWidth = lw; g.stroke(); };
  const bones = (Q, col, lw) => { for (const n of ACTOR_BONES) if (PARENT[n]) path([Q[PARENT[n]], Q[n]], col, lw); };
  if ($('onion').checked) for (const [d, col] of [[-1, 'rgba(199,146,234,0.75)'], [1, 'rgba(57,160,255,0.75)']]) {
    let q = S.p + d / (durS() * HZ);
    if (S.doc.loop) q = ((q % 1) + 1) % 1; else if (q < 0 || q >= 1) continue;
    bones(placed(actorPoseAt(S.id, q), J, pose0), col, 1.5);
  }
  if ($('trail').checked && S.joint) {
    const T = trailOf(S.joint, J, pose0);
    path(T.fine, 'rgba(232,192,112,0.55)', 1);
    for (const w of T.dots) { const s = project(w); if (s) { g.beginPath(); g.arc(s[0], s[1], 2.2, 0, 7); g.fillStyle = '#e8c070'; g.fill(); } }
  }
  bones(J, 'rgba(127,209,138,0.5)', 1.5);
  const bad = new Set(limitBreaks(pose0, RIG).map((x) => x.bone));
  for (const n of grabs()) {
    const s = project(J[n]), sel = n === S.joint;
    if (!s) continue;
    g.beginPath(); g.arc(s[0], s[1], sel ? 6.5 : EASY[n] || 3.5, 0, 7);
    g.fillStyle = bad.has(n) ? '#ff7a6a' : sel ? '#e8c070' : '#dfe3ea'; g.fill();
    g.strokeStyle = '#0b0d14'; g.lineWidth = 1; g.stroke();
  }
}

// ── The mouse in the picture ──────────────────────────────────────────────────────────────────────
const spot = (e) => { const r = over.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
over.addEventListener('contextmenu', (e) => e.preventDefault());
over.addEventListener('pointerdown', (e) => {
  over.setPointerCapture(e.pointerId);
  const [x, y] = spot(e);
  let best = null;
  if (!S.playing && recs[0] && e.button === 0) {
    const J = jointsOf(recs[0]);
    for (const n of grabs()) { const s = project(J[n]), d = s ? Math.hypot(s[0] - x, s[1] - y) - (EASY[n] ? 2 : 0) : 99; if (d < 12 && (!best || d < best.d)) best = { n, d, z: s[2] }; }
  }
  if (!best) { S.drag = { kind: e.button === 0 && !e.shiftKey ? 'orbit' : 'pan', x, y, yaw: cam.yaw, pitch: cam.pitch, at: cam.at.slice() }; return; }
  S.joint = best.n; panel();
  if ($('bare').checked) { say('you\'re looking at the clip without the edit: untick that to pose it', 'warn'); return; }
  const q = toBase(S.p), l = layer(), k = Math.hypot(recs[0].rows[0], recs[0].rows[4], recs[0].rows[8]);
  // the pose under this layer: the clip with the other layers on it. The drag is a move from where the joint was, so
  // anything the picture has that this hasn't (the hips let down to a planted foot) drops out
  const under = layClip(S.info.raw, { ...S.doc, marks: {}, layers: S.doc.layers.filter((_, i) => i !== S.layer) }, null, { B: ACTOR_BONE, replant: (P) => P })(Math.min(0.9999, q));
  const start = sampleOf(l, keyAt()?.t ?? q), at = actorPoseJoints(poseWith(under, start))[ACTOR_BONES.indexOf(best.n)];
  S.drag = { kind: 'pose', n: best.n, x, y, z: best.z, k, under: { r: Float64Array.from(under.r), root: under.root.slice() }, start, at, moved: false };
});
const poseWith = (base, s) => { const P = { r: Float64Array.from(base.r), root: base.root.map((v, j) => v + (s.root?.[j] || 0)) }; for (const [n, v] of Object.entries(s.bones)) for (let j = 0; j < 3; j++) P.r[ACTOR_BONE[n] * 3 + j] += (v[j] * Math.PI) / 180; return P; };
function dragTo(x, y) {
  const D = S.drag;
  if (D.kind === 'orbit') { cam.yaw = D.yaw - (x - D.x) * 0.008; cam.pitch = clamp(D.pitch - (y - D.y) * 0.006, -1.4, 1.2); return; }
  if (D.kind === 'pan') { const m = unproject(D.x - x, D.y - y, cam.dist); cam.at = D.at.map((v, j) => v + m[j]); return; }
  if (!D.moved) { if (Math.hypot(x - D.x, y - D.y) < 3) return; D.moved = true; checkpoint(); }
  const m = unproject(x - D.x, y - D.y, D.z).map((v) => v / D.k), foot = /^foot([LR])$/.exec(D.n);
  const r3 = (v) => Math.round(v * 1000) / 1000;
  edit((s) => {
    if (D.n === 'pelvis') { s.root = D.start.root.map((v, j) => r3(v + m[j])); return; }
    if (foot && !legFree(foot[1])) { s.feet[foot[1]] = D.start.feet[foot[1]].map((v, j) => r3(v + m[j])); return; }
    const out = reach(D.under, { bones: copy(D.start.bones), root: D.start.root }, D.n, D.at.map((v, j) => v + m[j]), RIG);
    s.bones = Object.fromEntries(Object.entries(out.bones).map(([n, v]) => [n, v.map((a) => Math.round(a * 10) / 10)]));
  });
}
over.addEventListener('pointermove', (e) => { if (S.drag) dragTo(...spot(e)); });
const drop = () => { const D = S.drag; S.drag = null; if (D?.moved) refresh(); };
over.addEventListener('pointerup', drop);
over.addEventListener('pointercancel', drop);
over.addEventListener('wheel', (e) => { e.preventDefault(); cam.dist = clamp(cam.dist * (e.deltaY > 0 ? 1.08 : 1 / 1.08), 0.6, 9); }, { passive: false });

// ── The timeline: the drawings, the marks, every layer's keys, and the picked joint's curves ──────
const tl = $('tl'), PAD = 14, ROW = { draw: 12, mark: 30, key: 56, top: 72 };
const tx = (p) => PAD + p * (tl.clientWidth - 2 * PAD);
const MARK_NAME = { load: 'load', contact: 'contact', recover: 'recover' };
const AXIS = ['#ff9a8a', '#7fd6a0', '#7ab8ff'];
function drawTime() {
  const dpr = Math.min(2, devicePixelRatio || 1), W = tl.clientWidth, H = tl.clientHeight, g = tl.getContext('2d');
  if (tl.width !== Math.round(W * dpr) || tl.height !== Math.round(H * dpr)) { tl.width = Math.round(W * dpr); tl.height = Math.round(H * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
  if (!S.doc) return;
  g.font = '10px ui-monospace, Menlo, Consolas, monospace'; g.textBaseline = 'middle';
  const M = marksNow(), D = durS() * HZ, c = M.contact ?? 0, first = c - Math.floor(c * D) / D;
  // the drawings, twelve a second, counted from the contact; a smeared one is filled
  for (let p = first; p < 1 - 1e-6; p += 1 / D) {
    const smeared = S.doc.smears.some((s) => { const m = M[s.at]; return m !== undefined && Math.abs(p - (m - 1 / D)) < 1e-4; });
    g.fillStyle = smeared ? '#e8c070' : '#2c3150'; g.fillRect(tx(p), ROW.draw - 6, Math.max(2, tx(Math.min(1, p + 1 / D)) - tx(p) - 2), 8);
  }
  for (const [n, p] of Object.entries(M)) {
    g.strokeStyle = '#ff9a8a'; g.lineWidth = 1; g.beginPath(); g.moveTo(tx(p), ROW.mark - 6); g.lineTo(tx(p), H); g.stroke();
    g.fillStyle = '#ff9a8a'; g.beginPath(); g.moveTo(tx(p) - 5, ROW.mark - 7); g.lineTo(tx(p) + 5, ROW.mark - 7); g.lineTo(tx(p), ROW.mark + 2); g.fill();
    g.textAlign = p > 0.85 ? 'right' : 'left'; g.fillText(MARK_NAME[n] || n, tx(p) + (p > 0.85 ? -7 : 7), ROW.mark - 2);
  }
  g.strokeStyle = '#23263a'; g.beginPath(); g.moveTo(PAD, ROW.key); g.lineTo(W - PAD, ROW.key); g.stroke();
  S.doc.layers.forEach((l, i) => { if (i !== S.layer) for (const k of l.keys) { g.fillStyle = '#5d6474'; g.fillRect(tx(toEdit(k.t)) - 1.5, ROW.key + 6, 3, 5); } });
  const cur = keyAt();
  for (const k of layer()?.keys || []) {
    const x = tx(toEdit(k.t)), bare = !Object.keys(k.bones || {}).length && !k.root && !k.feet;
    g.beginPath(); g.moveTo(x, ROW.key - 7); g.lineTo(x + 6, ROW.key); g.lineTo(x, ROW.key + 7); g.lineTo(x - 6, ROW.key); g.closePath();
    g.fillStyle = k === cur ? '#e8c070' : bare ? '#0b0d14' : '#c792ea'; g.fill(); g.strokeStyle = k === cur ? '#e8c070' : '#c792ea'; g.stroke();
  }
  // the picked joint's turns: the clip's own faint, the edited ones over them
  if (S.joint) {
    const b = ACTOR_BONE[S.joint] * 3, axes = POSE_BONES[S.joint]?.hinge ? [0] : [0, 1, 2], N = 120, bare = [], mine = [];
    for (let i = 0; i <= N; i++) { const p = Math.min(0.9999, i / N); bare.push(S.info.raw(Math.min(0.9999, toBase(p))).r.slice(b, b + 3)); mine.push(actorPoseAt(S.id, p).r.slice(b, b + 3)); }
    const all = axes.flatMap((a) => [...bare, ...mine].map((v) => v[a])), lo = Math.min(...all), hi = Math.max(...all, lo + 0.2), y = (v) => H - 6 - ((v - lo) / (hi - lo)) * (H - ROW.top - 10);
    for (const [set, alpha, lw] of [[bare, 0.35, 1], [mine, 1, 1.5]]) for (const a of axes) { g.globalAlpha = alpha; g.strokeStyle = AXIS[a]; g.lineWidth = lw; g.beginPath(); set.forEach((v, i) => (i ? g.lineTo(tx(i / N), y(v[a])) : g.moveTo(tx(0), y(v[a])))); g.stroke(); }
    g.globalAlpha = 1;
  }
  g.strokeStyle = '#39a0ff'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(tx(S.p), 2); g.lineTo(tx(S.p), H - 2); g.stroke();
  const ms = (p) => Math.round(p * durS() * 1000);
  $('clock').textContent = `${ms(S.p)} of ${ms(1)} ms` + (M.contact !== undefined ? ` · contact at ${ms(M.contact)} ms (${Math.round(S.info.marks.contact * S.info.dur0 * 1000)} in the code)` : '');
}
let tdrag = null;
const tp = (e) => clamp((e.clientX - tl.getBoundingClientRect().left - PAD) / (tl.clientWidth - 2 * PAD), 0, 1);
tl.addEventListener('pointerdown', (e) => {
  tl.setPointerCapture(e.pointerId);
  const y = e.clientY - tl.getBoundingClientRect().top, p = tp(e), near = (q) => Math.abs(tx(q) - tx(p)) < 8;
  setPlay(false);
  const mark = y > ROW.mark - 10 && y < ROW.mark + 8 ? Object.entries(marksNow()).find(([, q]) => near(q)) : null;
  const key = Math.abs(y - ROW.key) < 10 ? (layer()?.keys || []).find((k) => near(toEdit(k.t))) : null;
  if (mark) tdrag = { mark: mark[0] }; else if (key) { tdrag = { key, t0: key.t }; seek(toEdit(key.t)); } else { tdrag = {}; seek(p); }
});
tl.addEventListener('pointermove', (e) => {
  if (!tdrag) return;
  const p = tp(e);
  if (tdrag.mark) {
    if (!tdrag.moved) { tdrag.moved = true; checkpoint(); }
    const M = marksNow(), names = Object.keys(M).sort((a, b) => S.info.marks[a] - S.info.marks[b]), i = names.indexOf(tdrag.mark);
    S.doc.marks[tdrag.mark] = Math.round(clamp(p, (M[names[i - 1]] ?? 0) + 0.015, (M[names[i + 1]] ?? 1) - 0.015) * 1000) / 1000;
    apply(); return;
  }
  if (tdrag.key) {
    const keys = layer().keys, i = keys.indexOf(tdrag.key), t = Math.round(clamp(toBase(p), (keys[i - 1]?.t ?? -0.01) + 0.01, (keys[i + 1]?.t ?? (S.doc.loop ? 1.009 : 1.01)) - 0.01) * 1000) / 1000;
    if (t === tdrag.key.t) return;
    if (!tdrag.moved) { tdrag.moved = true; checkpoint(); }
    tdrag.key.t = t; apply(); seek(toEdit(t)); return;
  }
  seek(p);
});
tl.addEventListener('pointerup', () => { const d = tdrag; tdrag = null; if (d?.moved) refresh(); else panel(); });

function seek(p) { S.p = clamp(p, 0, 0.9999); cast.jump = true; if (!tdrag) panel(); }
function setPlay(on) { S.playing = on; $('play').textContent = on ? 'stop' : 'play'; $('play').className = on ? 'on' : ''; if (!on) panel(); }
// a drawing at a time, counted from the contact as the game counts them
function nudge(d) { const D = durS() * HZ, c = marksNow().contact ?? 0, i = (S.p - c) * D; setPlay(false); seek(c + (d > 0 ? Math.floor(i + 1.001) : Math.ceil(i - 1.001)) / D); panel(); }
function toKey(d) { const ks = (layer()?.keys || []).map((k) => toEdit(k.t)), t = d > 0 ? ks.find((k) => k > S.p + 0.004) : [...ks].reverse().find((k) => k < S.p - 0.004); setPlay(false); if (t !== undefined) seek(t); panel(); }

// ── The panel ─────────────────────────────────────────────────────────────────────────────────────
let clipboard = null;
// a number with a slider: one undo step a drag
function slider(label, v, [lo, hi, st], set) {
  let live = false;
  const keys = layer()?.keys.length;
  const begin = () => { if (!live) { live = true; checkpoint(); } };
  const n = h('input', { type: 'number', step: st, value: v }), r = h('input', { type: 'range', min: lo, max: hi, step: st, value: v });
  const go = (x, other) => { if (!Number.isFinite(x)) return; begin(); other.value = x; set(x); apply(); };
  n.addEventListener('input', () => go(+n.value, r)); r.addEventListener('input', () => go(+r.value, n));
  for (const e of [n, r]) e.addEventListener('change', () => { live = false; refresh(e === r || layer()?.keys.length !== keys); });
  return h('div', { class: 'field' }, h('label', {}, label), r, n);
}
function panel() {
  const side = $('side'), info = S.info, d = S.doc;
  if (!d) return;
  const put = [], l = layer(), key = keyAt(), kids = (...x) => put.push(...x);
  kids(h('h3', {}, 'LAYERS'));
  d.layers.forEach((q, i) => kids(h('div', { class: 'row' },
    h('button', { class: i === S.layer ? 'on' : '', onclick: () => { S.layer = i; refresh(); } }, i === S.layer ? '●' : '○'),
    h('input', { type: 'text', value: q.name, onchange: (e) => act(() => { q.name = e.target.value.trim() || 'layer'; })() }),
    h('button', { title: 'Take this layer out', onclick: act(() => { d.layers.splice(i, 1); S.layer = Math.max(0, S.layer - (i <= S.layer ? 1 : 0)); }) }, '×'))));
  if (l) kids(slider('strength', l.weight ?? 1, [0, 2, 0.05], (x) => { l.weight = clamp(x, 0, 2); }));
  kids(h('div', { class: 'tools' }, h('button', { onclick: act(() => { d.layers.push({ name: d.layers.length ? `layer ${d.layers.length + 1}` : 'edit', weight: 1, keys: [] }); S.layer = d.layers.length - 1; }) }, '+ layer')));
  if (!d.layers.length) kids(h('p', { class: 'hint' }, 'Drag a joint in the picture to start. A hand or the head pulls its limb, and the hips move over planted feet.'));

  kids(h('h3', {}, key ? `KEY AT ${Math.round(S.p * durS() * 1000)} MS` : 'BETWEEN KEYS'));
  kids(h('div', { class: 'tools' },
    !key && h('button', { title: 'Hold the pose as it is here (K)', onclick: act(() => edit(() => {})) }, '+ key'),
    key && h('button', { title: 'Delete', onclick: act(() => { l.keys = l.keys.filter((k) => k !== key); }) }, 'delete'),
    h('button', { title: 'This layer\'s pose here', onclick: () => { clipboard = copy(sampleOf(l, toBase(S.p))); panel(); } }, 'copy'),
    clipboard && h('button', { onclick: act(() => edit((s) => Object.assign(s, copy(clipboard)))) }, 'paste'),
    h('button', { title: 'Left for right', onclick: act(() => edit((s) => { const m = mirrorSample(s), f = s.feet; Object.assign(s, m, { feet: { L: [-f.R[0], f.R[1], f.R[2]], R: [-f.L[0], f.L[1], f.L[2]] } }); })) }, 'mirror'),
    h('button', { title: 'The clip\'s own pose here', onclick: act(() => edit((s) => Object.assign(s, { bones: {}, root: [0, 0, 0], feet: { L: [0, 0, 0], R: [0, 0, 0] } }))) }, 'clear')));
  if (key) {
    kids(slider('tension', key.tension || 0, [-1, 1, 0.05], (x) => { if (x) key.tension = clamp(x, -1, 1); else delete key.tension; }));
    kids(h('p', { class: 'hint' }, '1 stops at this pose, below 0 goes through it fast.'));
    const ez = h('select', { onchange: (e) => act(() => { if (e.target.value) key.ease = e.target.value; else delete key.ease; })() });
    for (const [v, n] of [['', 'a curve'], ['linear', 'even'], ['hold', 'hold, then jump']]) ez.add(new Option(n, v, false, (key.ease || '') === v));
    kids(h('div', { class: 'field' }, h('label', {}, 'to the next'), ez));
  }

  const n = S.joint, B = POSE_BONES[n], pick = h('select', { onchange: (e) => { S.joint = e.target.value; panel(); } });
  for (const [k, b] of Object.entries(POSE_BONES)) if (!info.walk || !/^(pelvis|thigh|shin|foot|toe)/.test(k)) pick.add(new Option(b.label, k, false, k === n));
  kids(h('h3', {}, 'JOINT'), h('div', { class: 'field' }, h('label', {}, 'which'), pick));
  if (B) {
    const s = sampleOf(l, key?.t ?? toBase(S.p)), v = s.bones[n] || [0, 0, 0], leg = /^(thigh|shin|foot|toe)([LR])$/.exec(n);
    for (const a of B.hinge ? [0] : [0, 1, 2]) kids(slider(B.hinge ? 'bend' : ['tip', 'turn', 'lean'][a], Math.round(v[a] * 10) / 10, [-120, 120, 1], (x) => edit((q) => { (q.bones[n] ||= [0, 0, 0])[a] = clamp(x, -180, 180); })));
    if (n === 'pelvis') for (const a of [0, 1, 2]) kids(slider(['across', 'up', 'ahead'][a] + ' m', s.root[a], [-0.6, 0.6, 0.005], (x) => edit((q) => { q.root[a] = x; })));
    if (leg && !legFree(leg[2])) {
      if (leg[1] === 'foot') for (const a of [0, 1, 2]) kids(slider(['across', 'up', 'ahead'][a] + ' m', s.feet[leg[2]][a], [-0.6, 0.6, 0.005], (x) => edit((q) => { q.feet[leg[2]][a] = x; })));
      kids(h('p', { class: 'hint' }, 'This foot is planted. Turning a joint of its leg lets go of it for the whole clip.'));
    } else if (leg) kids(h('p', { class: 'warn' }, 'This leg is keyed by its joints, so its foot isn\'t held to the floor.'));
    kids(h('div', { class: 'tools' }, h('button', { title: 'In every key of this layer', onclick: act(() => { for (const k of l?.keys || []) { delete k.bones?.[n]; if (n === 'pelvis') delete k.root; if (leg) delete k.feet?.[leg[2]]; } }) }, 'joint back to the clip')));
  }

  kids(h('h3', {}, 'TIMING'));
  if (!info.walk) kids(slider('length s', d.dur || info.dur0, [0.2, Math.max(3, info.dur0 * 2), 0.01], (x) => { d.dur = clamp(x, 0.2, 20); }));
  if (info.marks) {
    kids(h('p', { class: 'hint' }, 'Drag the red marks on the timeline. The poses stay as they are and the time between them stretches.'));
    kids(h('div', { class: 'tools' }, h('button', { disabled: !Object.keys(d.marks).length, onclick: act(() => { d.marks = {}; }) }, 'marks back to the clip')));
  } else kids(h('p', { class: 'hint' }, info.walk ? 'A walk goes as fast as they do, and its hips and legs carry it. Edit it from the waist up.' : 'This clip has no named moments.'));
  kids(slider('comic', d.toon ?? 1, [0, 1, 0.05], (x) => { if (x === 1) delete d.toon; else d.toon = clamp(x, 0, 1); }));
  kids(h('p', { class: 'hint' }, 'How much of Comic\'s own wind-up and overshoot goes on top of yours.'));
  kids(h('label', {}, h('input', { type: 'checkbox', checked: !!d.loop, onchange: (e) => act(() => { d.loop = e.target.checked; if (d.loop) for (const q of d.layers) q.keys = q.keys.filter((k) => k.t < 1); })() }), ' keys run on round the loop'));

  if (info.marks) {
    kids(h('h3', {}, 'SMEARS'));
    d.smears.forEach((s, i) => {
      const at = h('select', { onchange: (e) => act(() => { s.at = e.target.value; })() }), ch = h('select', { onchange: (e) => act(() => { s.chain = e.target.value; })() });
      for (const k of Object.keys(info.marks)) if (k !== 'load' && k !== 'recover') at.add(new Option(k, k, false, k === s.at));
      for (const [k, name] of [['armR', 'right arm'], ['armL', 'left arm'], ['legR', 'right leg'], ['legL', 'left leg']]) if (SMEAR_CHAINS[k]) ch.add(new Option(name, k, false, k === s.chain));
      kids(h('div', { class: 'row' }, h('label', {}, 'before'), at, ch, h('button', { onclick: () => { $('gameStill').checked = true; const M = marksNow(); seek(M[s.at] - 1 / (durS() * HZ)); } }, 'see it'), h('button', { onclick: act(() => { d.smears.splice(i, 1); }) }, '×')),
        slider('stretch', s.amount, [0.05, SMEAR_MOST, 0.05], (x) => { s.amount = clamp(x, 0.05, SMEAR_MOST); }));
    });
    kids(h('div', { class: 'tools' }, h('button', { onclick: act(() => { const b = strikeOf(S.id).blows.at(-1); d.smears.push({ at: 'contact', kind: 'stretch', chain: b.side === 'L' ? 'armL' : 'armR', amount: 0.35 }); }) }, '+ stretch smear')));
  }
  kids(h('h3', {}, 'CHECKS'), checks());
  // (a slider being dragged keeps its place: the panel is only rebuilt between drags)
  const top = side.scrollTop;
  side.replaceChildren(...put.filter(Boolean)); side.scrollTop = top;
}
function checks() {
  const errs = checkClipEdit(trimmed(), S.info), box = h('div', {});
  for (const e of errs) box.append(h('p', { class: 'bad' }, e));
  if (S.doc.layers.some((l) => l.keys.length)) {
    const w = warp(), fn = (p) => actorPoseAt(S.id, p), base = (p) => S.info.raw(Math.min(0.9999, w ? w.to(p) : p));
    for (const b of editBreaks(fn, base, ACTOR_BONE)) box.append(h('p', { class: 'warn' }, `${POSE_BONES[b.bone].label} goes to ${b.deg}° at ${Math.round(b.p * durS() * 1000)} ms, past what one does`));
  }
  if (!box.childElementCount) box.append(h('p', { class: 'good' }, 'nothing wrong with it'));
  return box;
}
function refresh(rebuild = true) {
  if (rebuild) panel();
  $('undo').disabled = !undo.length; $('redo').disabled = !redo.length;
  const dirty = changed();
  $('save').disabled = !dirty; $('revert').disabled = !dirty;
  $('about').textContent = `${S.info.walk ? 'walk' : S.info.marks ? 'attack' : S.info.once ? 'played once' : 'loop'}${S.info.mocap ? ' · motion capture' : ''} · ${files[S.id] ? 'edited' : 'as the code has it'}${dirty ? ' · not saved' : ''}`;
}

// ── The rest of the page ──────────────────────────────────────────────────────────────────────────
$('find').addEventListener('change', () => { const v = $('find').value.trim(); if (v && v !== S.id) { if (changed() && !confirm(`${S.id} has changes that aren't saved. Leave them?`)) { $('find').value = S.id; return; } open(v); } });
$('find').addEventListener('focus', () => $('find').select());
$('who').addEventListener('change', async () => { const id = $('who').value; const r = id ? await fetch('/api/npc-figure?id=' + encodeURIComponent(id)).catch(() => null) : null; settled = r?.ok ? await r.json() : {}; });
$('undo').addEventListener('click', () => step(undo, redo));
$('redo').addEventListener('click', () => step(redo, undo));
$('save').addEventListener('click', save);
$('revert').addEventListener('click', act(() => { S.doc = files[S.id] ? whole(files[S.id], S.id, S.info) : blank(S.id, S.info); S.layer = 0; }));
$('play').addEventListener('click', () => setPlay(!S.playing));
$('bare').addEventListener('change', apply);
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !['range', 'checkbox'].includes(e.target.type);
  if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); if (changed()) save(); return; }
  if (typing) return;
  const k = e.key.toLowerCase(), z = e.ctrlKey || e.metaKey;
  const go = z && k === 'z' && !e.shiftKey ? () => step(undo, redo) : z && (k === 'y' || k === 'z') ? () => step(redo, undo) : z ? null
    : { ' ': () => setPlay(!S.playing), '[': () => toKey(-1), ']': () => toKey(1), ',': () => nudge(-1), '.': () => nudge(1), k: () => { if (!keyAt()) act(() => edit(() => {}))(); }, delete: () => { const q = keyAt(); if (q) act(() => { layer().keys = layer().keys.filter((x) => x !== q); })(); } }[k];
  if (go) { e.preventDefault(); go(); }
});
addEventListener('beforeunload', (e) => { if (S.doc && changed()) e.preventDefault(); });

let last = 0;
// one frame: a console can call it with a time, since a hidden pane runs none of its own
function frame(now) {
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000)); last = now;
  if (S.playing && S.doc) {
    // a clip that isn't a loop stands a moment at its end before it goes again
    const rest = S.doc.loop ? 0 : 0.35 / durS();
    S.run = (S.run ?? S.p) + (dt * +$('speed').value) / durS();
    if (S.run >= 1 + rest) S.run %= 1 + rest;
    S.p = Math.min(0.9999, S.run);
  } else S.run = undefined;
  if (S.doc) draw(now);
}
function loop(now) { requestAnimationFrame(loop); frame(now); }

const names = [...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].map((c) => c.name).filter((n) => !/Wide$/.test(n));
$('clips').append(...[...new Set(names)].map((n) => h('option', { value: n })));
fetch('/api/npc-figures').then((r) => (r.ok ? r.json() : [])).then((list) => { for (const n of list) $('who').add(new Option(n.name || n.id, n.id)); }).catch(() => {});
for (const { doc } of (await fetch('/api/actor-clips').then((r) => r.json()).catch(() => ({ clips: [] }))).clips) if (doc) files[doc.id] = doc;
open(new URLSearchParams(location.search).get('clip') || 'atkSwing');
window.__clip = { S, cam, R, frame, seek, setPlay, open, save, edit, project, jointsOf, sampleKeys, get recs() { return recs; }, get said() { return said; } };
requestAnimationFrame(loop);
