// A SCENE: a short cutscene played in the room you're standing in, on its own furniture, with its own people.
// It's a sequence (client/shared/sequence.js: beats, shots, lines, acts, faces) whose set is the room itself, so
// the Broadcast Studio's vocabulary directs it, and the room is drawn by whoever draws rooms (the Room Stage, or
// GLASS on foot). Pure: no DOM, no GL, read by the client (panels/room-scene.js), the server (plugins/scenes) and
// the gate (scripts/content/scenes.mjs).
//
// A scene is a media_graphics row, `type: 'scene'`, its JSON in `content`:
//
//   { kind: 'scene', id, name, zone,
//     trigger: { npc, once: true },          // plays the first time you walk in while `npc` is there
//     then: 'talk rusty',                    // typed for you when it ends (optional)
//     roles: { rusty: { npc: 'npc_…', mark: 'crates' }, you: { you: true, mark: '@you' } },
//     marks: { crates: { at: [u, v], yaw, pose } },        // the room's own frame, metres; yaw in degrees, 0 faces +v
//     cameras: { door: { at: [u, v], h } },
//     beats: [ { id, shot, say: { role, lines }, hold, act: { role: act }, face: { role: mood },
//                (face may be [[seconds into the beat, mood], ...]; say may carry `mood`, the voice's)
//                look: { role: role | 'none' }, to: { role: mark }, turn: { role: role | degrees }, text } ] }
//
// `@you` is wherever you are when it starts, facing into the room. `to` walks a role to another mark across the beat
// (and the next beat waits for them to get there); `turn` turns a role to face another, or to a heading. `text` is
// the beat as prose, for a screen with no room drawn (the log rung).

import { timeline, shotCamera, actNamed } from './sequence.js';
import { isMood } from './expressions.js';

export const SCENE_FORMAT = 1;
export const WALK_MPS = 1.15;      // a man in no hurry crossing his own shop
const TURN_S = 0.6;                // a turn on the spot, start to finish

export function parseScene(text) {
  if (text && typeof text === 'object') return text.kind === 'scene' ? text : null;
  try { const d = JSON.parse(String(text || '')); return d?.kind === 'scene' ? d : null; } catch { return null; }
}

// the sequence inside a scene, as sequence.js takes one: each role on a mark named for itself, so a role's mark can
// move (scenePoses) without rewriting the roles
export const sceneSeq = (doc) => ({ id: doc.id, roles: Object.fromEntries(Object.keys(doc.roles || {}).map((r) => [r, { mark: r }])), beats: doc.beats || [] });

const facing = (deg) => { const a = (deg ?? 0) * Math.PI / 180; return [Math.sin(a), Math.cos(a)]; };
const headingOf = (du, dv) => Math.atan2(du, dv) * 180 / Math.PI;
const wrapDeg = (a) => ((a % 360) + 540) % 360 - 180;
const ease = (k) => k * k * (3 - 2 * k);

// Where each mark is: `@you` is `you` ({ at: [u, v], yaw }) when it starts.
export function sceneMarks(doc, you = null) {
  const out = {};
  for (const [name, m] of Object.entries(doc.marks || {})) out[name] = { pose: 'stand', yaw: 0, ...m, at: [...m.at] };
  out['@you'] = { pose: 'stand', at: you?.at ? [...you.at] : [0, 1], yaw: you?.yaw ?? 0 };
  return out;
}

// The beats in order with their times (sequence.js timeline), a walk's beat held long enough to get there.
export function sceneTimeline(doc, marks, { cast = {}, data = {}, seed = '' } = {}) {
  const tl = timeline(sceneSeq(doc), data, { cast, seed });
  const at = Object.fromEntries(Object.entries(doc.roles || {}).map(([r, v]) => [r, marks[v.mark]?.at || [0, 0]]));
  let shift = 0;
  for (const it of tl) {
    it.t0 += shift;
    let need = 0;
    for (const [r, m] of Object.entries(it.beat.to || {})) {
      const to = marks[m];
      if (!to || !at[r]) continue;
      need = Math.max(need, Math.hypot(to.at[0] - at[r][0], to.at[1] - at[r][1]) / WALK_MPS + TURN_S + 0.1);   // there, and turned to the mark's heading
      at[r] = to.at;
    }
    if (need > it.dur) { shift += need - it.dur; it.dur = need; }
  }
  return tl;
}
export const sceneLength = (tl) => (tl.length ? tl[tl.length - 1].t0 + tl[tl.length - 1].dur : 0);

// Every role where it is at `t`: { at, yaw (degrees, the room's frame), pose, walking, walked }, with the act and face
// the beat gives them. Worked from the top each call: a scene is a dozen beats, so it's cheap and never drifts.
export function scenePoses(doc, marks, tl, t) {
  const out = {};
  for (const [r, v] of Object.entries(doc.roles || {})) {
    const m = marks[v.mark] || { at: [0, 0], yaw: 0, pose: 'stand' };
    out[r] = { at: [...m.at], yaw: m.yaw ?? 0, pose: m.pose || 'stand', walking: false, walked: 0, gone: 0 };
  }
  const cur = tl.length ? tl.reduce((n, it, i) => (t >= it.t0 ? i : n), 0) : -1;
  for (let i = 0; i <= cur; i++) {
    const it = tl[i], into = Math.max(0, t - it.t0);
    for (const [r, name] of Object.entries(it.beat.to || {})) {
      const p = out[r], to = marks[name];
      if (!p || !to) continue;
      const du = to.at[0] - p.at[0], dv = to.at[1] - p.at[1], d = Math.hypot(du, dv), k = d ? Math.min(1, into * WALK_MPS / d) : 1;
      if (k < 1) {
        p.at = [p.at[0] + du * k, p.at[1] + dv * k]; p.yaw = headingOf(du, dv); p.walking = true; p.walked = p.gone + d * k;
      } else {
        // there: turned to the mark's own heading over a moment
        const tk = Math.min(1, (into - d / WALK_MPS) / TURN_S), from = d ? headingOf(du, dv) : p.yaw;
        p.at = [...to.at]; p.pose = to.pose || 'stand'; p.yaw = from + wrapDeg((to.yaw ?? from) - from) * ease(Math.max(0, tk));
        p.gone += d;
      }
    }
    for (const [r, aim] of Object.entries(it.beat.turn || {})) {
      const p = out[r];
      if (!p) continue;
      const want = typeof aim === 'number' ? aim : out[aim] ? headingOf(out[aim].at[0] - p.at[0], out[aim].at[1] - p.at[1]) : null;
      if (want == null) continue;
      const k = i < cur ? 1 : ease(Math.min(1, into / TURN_S));
      p.yaw += wrapDeg(want - p.yaw) * k;
    }
  }
  const it = cur >= 0 ? tl[cur] : null;
  for (const [r, p] of Object.entries(out)) {
    const act = it?.beat.act?.[r];
    p.act = act && !p.walking ? actNamed(act) || act : '';
    // the same act on the beats before this one carries on through the cut rather than starting again, so one lift
    // can be seen from three cameras
    let from = cur;
    while (act && from > 0 && tl[from - 1].beat.act?.[r] === act) from--;
    p.actAt = it ? Math.max(0, t - tl[from].t0) : 0;
    // a face is a mood, or a list of [seconds into the beat, mood] that changes through it, each eased in
    const mf = faceAt(it?.beat.face?.[r], it ? t - it.t0 : 0);
    p.mood = mf.m; p.moodI = mf.i;
    // who they look at: the beat's say, else whoever's talking, and the one talking looks at who they're talking to
    // (you, if you're in it; else the first other role)
    const others = Object.keys(out).filter((x) => x !== r), you = others.find((x) => doc.roles[x]?.you);
    const look = it?.beat.look?.[r] ?? (it?.role && it.role !== r ? it.role : it?.role === r ? you || others[0] || null : null);
    p.look = look && look !== 'none' && out[look] ? look : '';
  }
  return out;
}

const FACE_EASE_S = 0.35;
function faceAt(f, into) {
  if (Array.isArray(f)) {
    let m = '', since = into;
    for (const [at, mood] of f) if (into >= at) { m = mood; since = into - at; }
    return isMood(m) && m !== 'neutral' ? { m, i: Math.min(1, 0.25 + since / FACE_EASE_S) } : { m: '', i: 0 };
  }
  return isMood(f) && f !== 'neutral' ? { m: f, i: 1 } : { m: '', i: 0 };
}
// the mood a beat's speaker says their line in: the say's own `mood`, else the first face the beat gives them
export function sayMood(beat) {
  const r = beat?.say?.role, own = beat?.say?.mood;
  if (isMood(own)) return own;
  const f = beat?.face?.[r], m = Array.isArray(f) ? f[0]?.[1] : f;
  return isMood(m) && m !== 'neutral' ? m : null;
}

// A set for sequence.js's shotCamera: the room's size and the roles where they stand now, each on a mark of its own
// name, so a shot `on: ['rusty']` finds him wherever his walk has got to.
export function sceneSet(doc, room, poses) {
  const marks = {};
  for (const [r, p] of Object.entries(poses)) marks[r] = { at: p.at, yaw: p.yaw, pose: p.pose };
  return { room: { w: room?.w || 10, d: room?.d || 8, h: room?.h || 3 }, marks, cameras: doc.cameras || {}, focus: doc.focus || [0, 1.2, (room?.d || 8) / 2] };
}

// The camera for a beat at `k` through it, in the room's frame: where it is and a point it looks at, [u, y, v], and
// its height of view in degrees. Whoever draws the room carries the two points into its own world.
export function sceneShot(doc, room, poses, beat, k, seconds, aspect) {
  const set = sceneSet(doc, room, poses), seq = sceneSeq(doc);
  const c = shotCamera(set, seq, beat?.shot || {}, k, seconds, aspect);
  const cp = Math.cos(c.pitch);
  const look = [c.eye[0] + Math.sin(c.yaw) * cp, c.eye[1] + Math.sin(c.pitch), c.eye[2] + Math.cos(c.yaw) * cp];
  return { eye: c.eye, look, fov: c.fov };
}

// The scene as lines of prose, for a screen that draws no room: each beat's `text`, and its line said.
export function sceneProse(doc, tl, cast = {}) {
  const out = [];
  for (const it of tl) {
    if (it.beat.text) out.push({ kind: 'text', text: it.beat.text });
    if (it.text) out.push({ kind: 'say', who: cast[it.role]?.name || it.role, text: it.text });
  }
  return out;
}

// What's wrong with a scene: [] when nothing is.
export function checkScene(doc) {
  const out = [];
  if (!doc || doc.kind !== 'scene') return ['not a scene'];
  if (!doc.zone) out.push('no zone');
  const roles = doc.roles || {}, marks = { ...(doc.marks || {}), '@you': {} }, cams = doc.cameras || {};
  if (!Object.values(roles).some((r) => r.you)) out.push('no role is you');
  for (const [r, v] of Object.entries(roles)) {
    if (!v.you && !v.npc) out.push(`role ${r} is neither you nor an npc`);
    if (!marks[v.mark]) out.push(`role ${r} starts on mark ${v.mark}, which isn't one`);
  }
  for (const [n, m] of Object.entries(doc.marks || {})) if (!Array.isArray(m.at) || m.at.length !== 2) out.push(`mark ${n} has no at [u, v]`);
  if (doc.trigger?.npc && !Object.values(roles).some((r) => r.npc === doc.trigger.npc)) out.push(`the trigger's npc ${doc.trigger.npc} has no role`);
  if (!(doc.beats || []).length) out.push('no beats');
  for (const b of doc.beats || []) {
    const id = b.id || '?';
    if (b.shot?.cam && !cams[b.shot.cam]) out.push(`beat ${id}: camera ${b.shot.cam} isn't one`);
    for (const r of [].concat(b.shot?.on || [])) if (!roles[r]) out.push(`beat ${id}: the shot is on ${r}, who isn't a role`);
    if (b.say && !roles[b.say.role]) out.push(`beat ${id}: ${b.say.role} speaks but isn't a role`);
    if (b.say && roles[b.say.role]?.you) out.push(`beat ${id}: you never speak in a scene`);
    for (const [r, m] of Object.entries(b.to || {})) { if (!roles[r]) out.push(`beat ${id}: ${r} walks but isn't a role`); if (!marks[m]) out.push(`beat ${id}: ${r} walks to ${m}, which isn't a mark`); }
    for (const [r, a] of Object.entries(b.act || {})) { if (!roles[r]) out.push(`beat ${id}: ${r} acts but isn't a role`); if (!actNamed(a)) out.push(`beat ${id}: ${r}'s act ${a} isn't one`); }
    for (const [r, f] of Object.entries(b.face || {})) for (const m of Array.isArray(f) ? f.map((x) => x?.[1]) : [f]) if (!isMood(m)) out.push(`beat ${id}: ${r}'s face ${m} isn't a mood`);
    if (b.say?.mood && !isMood(b.say.mood)) out.push(`beat ${id}: the line's mood ${b.say.mood} isn't one`);
    for (const [r, a] of Object.entries(b.turn || {})) if (typeof a !== 'number' && !roles[a]) out.push(`beat ${id}: ${r} turns to ${a}, who isn't a role`);
  }
  return out;
}

// how far round a heading (degrees, the room's frame) points, as [du, dv]
export const sceneFacing = facing;
