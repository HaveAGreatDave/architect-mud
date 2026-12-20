// ROOM · A SCENE (client/shared/room-scene.js): a short cutscene in the room you're stood in. The server sends one
// (`room_scene`, plugins/scenes) the first time you walk in on somebody a scene is written for; whoever draws the room
// plays it: the Room Stage (room-stage.js) or GLASS on foot (freelook-view.js). This is the part they share: the clock,
// the letterbox and the caption, the voice, and each frame the camera and the cast's bodies in the room's own frame.
//
// It decides nothing and sends nothing but `scenedone` at the end (and the scene's `then`, a verb typed for you). The
// host asks `frame(now, L, aspect)` each frame while it's on, puts the camera first in its chain, lays the patches
// over the bodies it was going to draw, draws you from `you` and holds your walking. Escape skips it.

import { loadCss } from '../../../shared/dom.js';
import { sceneMarks, sceneTimeline, sceneLength, scenePoses, sceneShot, sayMood } from '../../../shared/room-scene.js';
import { roomYaw } from '../../../shared/room-layout.js';
import { actClip, clipOnce, clipDur } from './gl/room-people.js';
import { sayAloud } from './npc-bubbles.js';

const CSS = await loadCss(new URL('./room-scene.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('room-scene-css')) return;
  const s = document.createElement('style');
  s.id = 'room-scene-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const TAIL_S = 0.6;     // the last shot held a moment before the bars open
const EYE_M = 1.55;     // where a body's eyes are when somebody looks at them, standing
const SIT_EYE_M = 1.15;

let current = null;     // one scene at a time, whoever's drawing it
export const sceneOn = () => !!current && !current.done;
export const currentScene = () => current;

// `msg` is the server's: { scene, cast: { role: { id, name, sex } }, you: { id, name, sex } }. `start` is
// { at: [u, v], yaw } where you stand in the room's frame (yaw in the scene's degrees, 0 facing +v), and `room`
// the room's { w, d, h }. `send(cmd)` types a verb for you, quietly.
export function playScene(msg, { start, room, send }) {
  stopScene(true);
  const doc = msg.scene;
  if (!doc?.beats?.length) return null;
  ensureStyles();
  const cast = { ...(msg.cast || {}) };
  for (const [r, v] of Object.entries(doc.roles || {})) if (v.you) cast[r] = { ...(msg.you || {}), you: true };
  const marks = sceneMarks(doc, start);
  const tl = sceneTimeline(doc, marks, { cast, seed: String(msg.you?.id || '') });
  const S = { doc, cast, marks, tl, room, send, t0: 0, t: 0, beat: -1, done: false, skipped: false, lastNow: 0 };

  // the letterbox, the caption in the bottom bar, and how to skip it
  const el = document.createElement('div');
  el.className = 'rsc';
  el.innerHTML = '<div class="rsc-dip"></div><div class="rsc-bar rsc-top"></div><div class="rsc-bar rsc-bot"><div class="rsc-cap"><b class="rsc-who"></b><span class="rsc-line"></span></div></div><button class="rsc-skip" type="button">Skip <kbd>Esc</kbd></button>';
  document.body.appendChild(el);
  document.body.classList.add('scene-playing');
  requestAnimationFrame(() => el.classList.add('on'));
  S.el = el; S.dip = el.querySelector('.rsc-dip'); S.who = el.querySelector('.rsc-who'); S.line = el.querySelector('.rsc-line');
  el.querySelector('.rsc-skip').addEventListener('click', () => skip());
  // the keys are the scene's while it plays: Escape skips, and nothing else walks you or opens a panel. Typing in a
  // box (the command line) still types.
  S.onKey = (e) => {
    if (S.done) return;
    const typing = e.target?.closest?.('input, textarea, [contenteditable="true"]');
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); skip(); return; }
    if (!typing) { e.stopImmediatePropagation(); e.preventDefault(); }
  };
  window.addEventListener('keydown', S.onKey, true);
  current = S;
  return S;
}

export function skip() { if (current && !current.done) { current.skipped = true; finish(current); } }

// `quiet`: replaced by another scene, or the room's gone: nothing sent
export function stopScene(quiet = false) { if (current && !current.done) finish(current, quiet); }

function finish(S, quiet = false) {
  S.done = true;
  window.removeEventListener('keydown', S.onKey, true);
  document.body.classList.remove('scene-playing');
  S.el.classList.remove('on');
  setTimeout(() => S.el.remove(), 500);
  if (current === S) current = null;
  if (quiet) return;
  S.send?.(`scenedone ${S.doc.id}${S.skipped ? ' skipped' : ''}`);
  if (S.doc.then) setTimeout(() => S.send?.(S.doc.then), S.skipped ? 50 : 350);
}

// A spoken beat: voiced in the speaker's own voice (npc-bubbles.js, so the mouth moves to it on whichever stage),
// captioned, and the beats after it pushed back if the voice runs longer than the beat.
function enterBeat(S, i) {
  const first = S.beat < 0;
  S.beat = i;
  const it = S.tl[i];
  // a dissolve or a dip is a short dip to black over the cut: the room is drawn live, so there's no old picture to fade
  const cut = it.beat.shot?.cut;
  if (!first && (cut === 'dissolve' || cut === 'dip') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    S.dip.classList.remove('go'); void S.dip.offsetWidth; S.dip.classList.add('go');
  }
  if (!it.text) { S.who.textContent = ''; S.line.textContent = ''; S.el.classList.remove('said'); return; }
  const who = S.cast[it.role] || {};
  S.who.textContent = who.name ? `${who.name}` : '';
  S.line.textContent = it.text;
  S.el.classList.add('said');
  const mood = sayMood(it.beat), res = who.name && !who.you ? sayAloud(who.name, it.text, who.sex || null, mood ? { m: mood, i: 0.9 } : null) : null;
  const need = res ? (res.delay || 0) + (res.duration || 0) + 0.35 : 0;
  if (need > it.dur) {
    const more = need - it.dur;
    it.dur += more;
    for (const later of S.tl) if (later.t0 > it.t0) later.t0 += more;
  }
}

// This frame: the camera ({ eye, look, fov } in the room's frame, [u, y, v]) and a body patch for each of the cast
// by id, ready to lay over the host's own body for them (room-stage.js bodiesNow, oneworld-people.js roomBodies). `you`
// is your whole body, which neither host draws in a room. Null when no scene is on.
export function sceneFrame(now, L, aspect = 1.6) {
  const S = current;
  if (!S || S.done || !L) return null;
  if (!S.t0) S.t0 = now;
  // the clock stops while the page isn't drawing (a hidden tab), rather than the scene running on unseen
  const dt = S.lastNow ? Math.max(0, Math.min(0.1, (now - S.lastNow) / 1000)) : 0;
  S.lastNow = now;
  S.t += dt;
  const len = sceneLength(S.tl);
  if (S.t >= len + TAIL_S) { finish(S); return null; }
  let i = 0;
  for (let n = 0; n < S.tl.length; n++) if (S.t >= S.tl[n].t0) i = n;
  if (i !== S.beat) enterBeat(S, i);
  const it = S.tl[i], k = Math.min(1, (S.t - it.t0) / Math.max(0.1, it.dur));
  const poses = scenePoses(S.doc, S.marks, S.tl, S.t);
  const cam = sceneShot(S.doc, S.room, poses, it.beat, k, S.t - it.t0, aspect);
  const bodies = new Map();
  let you = null;
  for (const [r, p] of Object.entries(poses)) {
    const who = S.cast[r];
    if (!who?.id) continue;
    const patch = bodyPatch(L, p, poses);
    if (who.you) you = { id: who.id, ...patch };
    else bodies.set(who.id, patch);
  }
  return { cam, bodies, you, beat: it.beat, t: S.t, focus: sceneFocus(it, poses, cam) };
}

// Where the lens holds this frame, [u, y, v] in the room's frame at the subject's eyes: whoever's speaking, else who
// the shot is on, else the one of the cast nearest the middle of the picture. The autofocus reads the middle, which
// in a two-shot is the wall between them, so the people went soft.
function sceneFocus(it, poses, cam) {
  const eyeOf = (p) => p && [p.at[0], p.pose === 'sit' ? SIT_EYE_M : EYE_M, p.at[1]];
  if (it.text && poses[it.role]) return eyeOf(poses[it.role]);
  for (const r of [].concat(it.beat.shot?.on || [])) if (poses[r]) return eyeOf(poses[r]);
  const f = [cam.look[0] - cam.eye[0], cam.look[1] - cam.eye[1], cam.look[2] - cam.eye[2]], fl = Math.hypot(...f) || 1;
  let best = null, bk = 0.5;
  for (const p of Object.values(poses)) {
    const e = eyeOf(p), d = [e[0] - cam.eye[0], e[1] - cam.eye[1], e[2] - cam.eye[2]], dl = Math.hypot(...d) || 1;
    const k = (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / (dl * fl);
    if (k > bk) { bk = k; best = e; }
  }
  return best;
}

// A role's pose as a body's fields: where they stand, the way they face (the world's yaw, as the figure takes it), the
// walk or the act's clip and how far into it, the face, and who they're looking at.
function bodyPatch(L, p, poses) {
  const a = p.yaw * Math.PI / 180, out = { at: [...p.at], yaw: roomYaw(L, Math.sin(a), Math.cos(a)), pose: p.pose };
  if (p.walking) { out.clip = 'walk'; out.walked = p.walked; }
  else if (p.act) {
    const clip = actClip(p.act, p.pose);
    if (clip) {
      const once = clipOnce(clip);
      out.clip = clip;
      out.phase = once ? Math.min(0.999, p.actAt / once) : (p.actAt / clipDur(clip)) % 1;
    }
  }
  if (p.mood) out.mood = { m: p.mood, i: p.moodI ?? 1 };
  // (a body in a scene: what it sets down stays put till the scene's over, gl/room-people.js crateInRoom)
  out.scene = true;
  const q = p.look && poses[p.look];
  if (q) { out.watch = L.world(q.at[0], q.at[1], q.pose === 'sit' ? SIT_EYE_M : EYE_M); out.watchHold = true; }
  return out;
}
