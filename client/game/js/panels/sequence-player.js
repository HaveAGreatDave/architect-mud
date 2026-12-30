// THE SEQUENCE PLAYER. A sequence (client/shared/sequence.js) on its set: the room, the cast in it,
// the cut between cameras and the graphics over the picture. Mounted by the TV for a live broadcast
// and by the Broadcast Studio to preview one, and it doesn't know which show it's playing.
//
// Two clocks. In `clock` mode it times itself and speaks the lines (the Studio). In `cued` mode the
// broadcast owns the time: `cue(i, text)` jumps to spoken beat i as its line airs, a silent beat after
// it runs on by itself, and the picture holds at the next spoken beat until that one's cued.
//
// A show with no sequence plays `live`: `liveStart` puts its people on the set's marks and each
// `liveLine` makes a beat as the line airs, shot by autoShot. That's every text show on the TV.
//
// The picture is gl/room-renderer.js, so a set is lit, inked and peopled exactly as a flat is. The people are
// the close-up figure (figure.js) in the comic manner, their mouths off lip-sync.js.
//
// ⚠ ONE RENDERER DRAWS BOTH CAMERAS. A picture in picture on `cam:` draws the frame from that camera
// first and copies it, then draws the programme over it, all in one task, since neither is kept.

import { createRoomRenderer } from './gl/room-renderer.js';
import { presentTarget } from './gl/core/present.js';
import { buildSet, SET_FRAME, SET_PIECES } from './gl/set-mesh.js';
import { figurePeople, actClip, clipDur, clipOnce } from './gl/room-people.js';
import { figureAhead } from './figure-ahead.js';
import { NPC_ACTS, speakerOf, moodOfLine, moodOfSpeech } from '../../../shared/npc-acts.js';
import { createGfxLayer, paintSlate, paintBoard } from './sequence-gfx.js';
import { placeOf, regionsOf, regionOf, peopleIn } from '../../../shared/seq-clear.js';
import { paintBank } from './gl/screen-bank.js';
import { timeline, timelineLength, beatAt, gfxAt, shotCamera, roleMark, fill, tableRows, autoShot, lineSeconds, CUTS, actNamed, sourceKind, camerasFacing, directionOf, parseCamLabel, cameraOf } from '../../../shared/sequence.js';
import { mouthTrack, textTrack, mouthAt } from '../../../shared/lip-sync.js';
import { isMood, moodSpec } from '../../../shared/expressions.js';
import { effortFromLine } from '../../../shared/delivery.js';
import { applyDress, dressSet, dressAt } from '../../../shared/stage-dress.js';
import { isStaged } from '../../../shared/stage-action.js';
import { sampleTrack, layPose } from '../../../shared/pose-keys.js';
import { ACTOR_BONES, actorPoseAt, actorPoseSkin, actorPoseJoints } from './actor3d.js';

// the actor rig as the keyed poses take it (client/shared/pose-keys.js)
const RIG = { bones: ACTOR_BONES, joints: actorPoseJoints };

const PIP_MS = 80;       // a second camera, twelve times a second
const FEED_MS = 33;      // the feed's picture is only copied, so it moves as the feed does
const WALL_MS = 66;      // the live feed on the wall
const TURN_K = 0.1;      // how fast a body turns to whoever's talking, a frame
const MONO = 'grayscale(1) contrast(1.18) brightness(1.06)';   // a set's `picture: 'mono'`
const NO_WIN = { p: [0, -40, 0], n: [0, 1, 0], a: [0.01, 0, 0], b: [0, 0, 0.01], k: 0 };

const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

// `onFrame` is called straight after each frame is drawn, while its picture is still in the buffer: a
// set in the Room Stage copies it from there (room-tv.js), since a WebGL picture is gone after the task.
// `onAir` false draws a set as the room it is, never in black and white (the studio floor, room-studio.js).
export function createSequencePlayer(host, { mode = 'clock', phone = false, beats = 1, feed = null, photo = null, crest = null, foot = 0, speak = null, onBeat = null, onRoll = null, onEnd = null, onFrame = null, onAir = true, gl = null, fps = 0, canvas: given = null } = {}) {
  const canvas = given || document.createElement('canvas');   // (`canvas`: one whose programs are compiled, room-renderer.js warmRoomCanvas)
  canvas.className = 'sq-canvas';
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block';
  const veil = document.createElement('canvas');       // the outgoing picture, under a dissolve or a wipe
  veil.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;pointer-events:none;opacity:0';
  const black = document.createElement('div');
  black.style.cssText = 'position:absolute;inset:0;background:#000;pointer-events:none;opacity:0';
  host.append(canvas, veil, black);
  // `gl` (gl-core.md phase 6, the TV feed): GLASS's context, or a function giving it. The set draws into a target on
  // it (R.out) and the wall TV composites that (texture()); `canvas` then only holds the size, and a copy off it (a
  // cut's veil, an inset, a thumbnail) is read back from the target by `pic()`.
  const hostGl = typeof gl === 'function' ? gl() : gl;
  // ⚠ FULL SCREEN SHOWS `canvas` ITSELF, which on GLASS's context nothing draws on: while the set is full screen each
  // frame is put on it (render) through the host's own buffer (gl/core/present.js), with no read-back.
  // So it is while the set's a box over a replay (tv-stage.js `box`), which the wall set paints with the page.
  const fullOn = () => { const f = document.fullscreenElement; return !!(hostGl && ((f && f.contains(host)) || host.classList.contains('tv-stage-box'))); };
  const sizeOf = () => {
    const dpr = Math.min(phone ? 1.5 : 2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    return [w, h];
  };
  // a show airs only its finished people: never the plain stand-in while the lit figure links
  const R = createRoomRenderer(canvas, hostGl ? { phone, gl: hostGl, size: sizeOf, standIn: false } : { phone, standIn: false });
  if (!R) { canvas.remove(); veil.remove(); black.remove(); return null; }
  let readCv = null, readBuf = null;
  const pic = () => {
    const o = hostGl && R.out;
    if (!o) return canvas;
    readCv ??= document.createElement('canvas');
    if (readCv.width !== o.w || readCv.height !== o.h) { readCv.width = o.w; readCv.height = o.h; readBuf = null; }
    readBuf ??= new Uint8ClampedArray(o.w * o.h * 4);
    hostGl.bindFramebuffer(hostGl.FRAMEBUFFER, o.fbo);
    hostGl.readPixels(0, 0, o.w, o.h, hostGl.RGBA, hostGl.UNSIGNED_BYTE, readBuf);
    hostGl.bindFramebuffer(hostGl.FRAMEBUFFER, null);
    const img = new ImageData(o.w, o.h), row = o.w * 4;
    for (let y = 0; y < o.h; y++) img.data.set(readBuf.subarray((o.h - 1 - y) * row, (o.h - y) * row), y * row);   // row 0 at the bottom
    readCv.getContext('2d').putImageData(img, 0, 0);
    return readCv;
  };
  const gfx = createGfxLayer(host, { photo, crest });
  // A `clear` sequence (sequence.js): the shot leaves room for what's up, and each graphic takes its place from
  // what's left (seq-clear.js), worked out once for as long as it's up at one shape of screen. `foot` is how much of
  // the bottom the captions take, a number or a function of (width, height, timeline).
  const footNow = () => Math.max(0, Math.min(0.32, +(typeof foot === 'function' ? foot(canvas.clientWidth || canvas.width, canvas.clientHeight || canvas.height, S.tl) : foot) || 0));
  const aspectNow = () => canvas.width / Math.max(1, canvas.height);
  const clearOf = (it, f = footNow()) => (it.clear ? { ...it.clear, foot: f } : null);
  let places = new Map(), placeKey = '', footSet = '';
  function placed(list) {
    if (!S.seq.clear) return list;
    const aspect = aspectNow(), f = footNow(), key = `${aspect.toFixed(3)}|${f.toFixed(3)}`;
    if (key !== placeKey) { places = new Map(); placeKey = key; }
    return list.map((x) => {
      if (!places.has(x.key)) places.set(x.key, placeOf(S.set, S.seq, S.tl, x, { aspect, foot: f }));
      return { ...x, rect: places.get(x.key) };
    });
  }

  const wallCanvas = document.createElement('canvas');
  wallCanvas.width = 1024; wallCanvas.height = 384;
  const blank = document.createElement('canvas'); blank.width = blank.height = 2;

  let S = null, raf = 0, last = 0, playing = false, t = 0, beatNow = -1, lastPip = 0, lastFeed = 0, lastWall = 0, wallKey = '', cueLimit = Infinity, trans = null;
  const lips = new Map(), turned = new Map(), facedAt = new Map();

  // ── live: the beats are made as the lines air ──
  const LIVE_KEEP = 40;
  const WALK_MS = 1.45;   // a host's brisk pace across his own stage, metres a second (startWalk, stepWalk)
  // `supers`: name supers over a speaker's first line, which only a news show puts up (tv-stage.js)
  const hashStr = (str) => { let h = 0x811c9dc5; for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 0x01000193); h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); return h ^ (h >>> 16); };
  // `episode` names this airing (tv-stage.js: the broadcast and the day), which picks a look's `wardrobe` (seat)
  function liveStart({ set, people = [], data = {}, supers = false, track = null, episode = '' }) {
    load({ seq: { id: 'live', roles: {}, beats: [] }, set, cast: {}, data, seed: 'live' });
    S.episode = episode;
    // `billed` is the name a line airs under ("THE CONTROL VOICE says"), and it's the same person as `name`
    S.live = { looks: new Map(people.map((p) => [p.name, p])), billed: new Map(people.filter((p) => p.billed).map((p) => [String(p.billed).toLowerCase(), p.name])), said: new Map(), prev: null, prevRole: '', n: 0, k: 0, home: new Map(), moods: new Map(), after: new Map(), supers };
    for (const p of people) if (!p.later && !p.heard) seat(p.name);   // `later` takes a chair when they first speak; `heard` never does (a call from outside)
    // the moods the script has put them in so far, for a viewer tuning in now
    for (const p of people) { const m = moodSpec(p.mood), r = m && Object.keys(S.cast).find((k) => S.cast[k].name === p.name); if (r) S.live.moods.set(r, m); }
    // the show's direction track, polished in the Broadcast Studio (plugins/broadcast trackFor): followed in order
    S.live.track = track?.beats?.length ? { beats: track.beats, roles: track.roles || {}, i: 0 } : null;
    // a mark kept `for` somebody is filled before they speak, so the desk is never empty at the open
    for (const m of Object.values(S.set.marks || {})) for (const name of [].concat(m.for || [])) seat(name);
    // anybody the show has already moved (the host mid-monologue, for a viewer tuning in now)
    for (const p of people) if (p.to) liveBlock(p.name, p.to, { cut: false });
    // the set before anybody's said anything
    const shot = autoShot(S.set, S.seq, '', {});
    S.seq.beats.push({ id: 'l0', shot, gfx: [] });
    S.tl.push({ i: 0, beat: S.seq.beats[0], role: '', text: '', spoken: false, t0: 0, dur: 4, data: S.data });
    cueLimit = Infinity;
    playing = true;
    start();
  }
  // somebody's seat: the next free mark, or none, and then they're heard and not seen
  // (`sex`: theirs, off the line they're saying, so a stranger's body goes with their voice)
  function seat(name, sex = null) {
    name = S.live.billed?.get(String(name).toLowerCase()) || name;
    const L = S.live, have = Object.keys(S.cast).find((r) => S.cast[r].name === name);
    if (have) return have;
    if (L.looks.get(name)?.heard) return '';
    // a line under one word, "John" or "AKERSON", is whoever's cast under that first name or surname,
    // or he'd take a free mark as a stranger with a rolled face and his own lower third
    const one = !/\s/.test(String(name).trim()) && roleNamed(name);
    if (one) return one;
    // the monologue's mark is somewhere to go, not a seat (liveBlock)
    // a mark kept `for` somebody (the commentators' chairs in a booth) is theirs, and nobody else's
    const used = new Set(Object.values(S.seq.roles).map((r) => r.mark)), marks = S.set.marks || {}, lc = String(name).toLowerCase();
    const kept = (m) => [].concat(marks[m].for || []).map((x) => String(x).toLowerCase());
    const mark = Object.keys(marks).find((m) => !used.has(m) && kept(m).includes(lc))
      || Object.keys(marks).find((m) => !used.has(m) && !marks[m].standup && !marks[m].walk && !kept(m).length)
      || floorSpot();
    if (!mark) return '';
    const role = `p${Object.keys(S.cast).length + 1}`;
    S.seq.roles[role] = { mark, label: name };
    const dressed = S.set.looks?.[lc];
    // a look with a `wardrobe` (a list of figures laid over its own) wears a different one each airing: Tug Brennan's suits
    const wr = dressed?.wardrobe?.length ? dressed.wardrobe[(hashStr(`${S.episode || ''}|${lc}`) >>> 0) % dressed.wardrobe.length] : null;
    const fig = dressed ? (wr ? { ...(dressed.figure || {}), ...wr } : dressed.figure || null) : null;
    S.cast[role] = L.looks.get(name) || { id: `viewer:${name}`, name, ...(sex ? { sex } : {}), ...(dressed ? { sex: dressed.sex || sex, figure: fig } : {}) };
    return role;
  }
  // The marks are all taken: somebody else in the room (an NPC on the studio floor while a show's on) stands
  // on open floor instead of vanishing. A spot clear of the furniture, the marks, the cameras and the walls,
  // toward the back so the show stays in front, facing the set's focus. It's a mark made for them, on this
  // stage's own copy of the set, and it's no seat: never kept `for` anybody and never a standup or a walk.
  const FLAT = new Set(['wall', 'panelling', 'joists', 'rug', 'bulb', 'sign', 'poster', 'corkboard', 'can_wall']);
  function floorSpot() {
    const set = S.set, room = set.room || {}, w = +room.w || 0, d = +room.d || 0;
    if (!w || !d) return '';
    const marks = set.marks || {};
    const busy = [];
    for (const p of set.pieces || []) if (Array.isArray(p.at) && !FLAT.has(p.type)) busy.push([p.at[0], p.at[1], Math.max(0.6, (+p.w || 0) / 2 + 0.35)]);
    for (const m of Object.values(marks)) if (Array.isArray(m.at)) busy.push([m.at[0], m.at[1], 0.8]);
    for (const c of Object.values(set.cameras || {})) if (Array.isArray(c.at)) busy.push([c.at[0], c.at[1], 1]);
    const [fu, , fv] = set.focus || [0, 0, d / 2];
    let best = null;
    for (let v = d - 0.6; v >= 1.2; v -= 0.3) {
      for (let u = -w / 2 + 0.6; u <= w / 2 - 0.6; u += 0.3) {
        const clear = Math.min(...busy.map(([bu, bv, r]) => Math.hypot(u - bu, v - bv) - r));
        if (clear < 0) continue;
        // further back first, then the more room around it
        const score = v + Math.min(clear, 0.6);
        if (!best || score > best.score) best = { u, v, score };
      }
    }
    if (!best) return '';
    const name = `floor${Object.keys(marks).length + 1}`;
    const yaw = Math.round(Math.atan2(fu - best.u, fv - best.v) * 180 / Math.PI);
    S.set = { ...set, marks: { ...marks, [name]: { at: [+best.u.toFixed(2), +best.v.toFixed(2)], yaw, pose: 'stand', label: 'Standing by' } } };
    return name;
  }
  // How far through its beat the camera's move is. A beat lengthened while on air (liveLine's `goOn`) carries on
  // from where it was over its new length, so the picture never jumps back.
  const kOf = (it, at) => (it.ext ? it.ext.k0 + (1 - it.ext.k0) * Math.min(1, Math.max(0, (at - it.ext.t1) / Math.max(0.01, it.ext.dur))) : Math.min(1, Math.max(0, (at - it.t0) / it.dur)));
  // The cast again, mid-show (tv-stage.js asks when somebody it wasn't given speaks: a guest on a highlight
  // show): whoever's new takes a seat and whoever was seated as a stranger gets their own look, in place. It
  // never starts the set again, which put everybody back on their marks and the camera back on the wide.
  function liveCast(people = []) {
    if (!S?.live) return false;
    const L = S.live;
    for (const p of people) {
      if (!p?.name) continue;
      L.looks.set(p.name, p);
      if (p.billed) L.billed.set(String(p.billed).toLowerCase(), p.name);
      const r = Object.keys(S.cast).find((k) => S.cast[k].name === p.name || (p.billed && String(S.cast[k].name).toLowerCase() === String(p.billed).toLowerCase()));
      if (r) { if (String(S.cast[r].id || '').startsWith('viewer:')) S.cast[r] = p; } else if (!p.later && !p.heard) seat(p.name);
    }
    for (const r of bodiesAt(null)) builtAhead(r);
    return true;
  }
  // a beat made now, as the line or the direction airs
  // ── a graphic beside whoever's talking ──
  // The show's own graphics (tv-stage.js `graphic`: a table, a chart, a head to head), drawn as a `clear` sequence's
  // are: while one's up, everybody has one shot that leaves the same part of the picture free, so it never covers
  // them and never moves as the picture cuts between them. It goes up with the next line, or on its own shortly.
  const UP_WAIT = 450;
  // `on` names whose line it waits for (a guest's name, which isn't the host's who's introducing them).
  function liveGraphic({ gfx: list = [], data = {}, secs = 12, sting = '', on = '' } = {}) {
    if (S?.live) S.live.next = { list, data, secs, sting, on, at: performance.now() };
  }
  function planUp(list) {
    const rooms = new Set(list.map(regionOf).filter(Boolean)), roles = Object.keys(S.cast).filter((r) => roleMark(S.set, S.seq, r));
    if (!rooms.size || !roles.length) return null;
    const look = { aspect: aspectNow(), foot: footNow() }, area = (b) => (b ? b.w * b.h : 0), cams = Object.keys(S.set.cameras || {}), wide = !rooms.has('left') && !rooms.has('right');
    const base = { side: '', low: rooms.has('low'), top: rooms.has('top'), name: rooms.has('name') };
    const best = (on, frame, clear) => {
      let top = null;
      for (const cam of cams) {
        const shot = { cam, frame, on, move: 'none', cut: 'cut' }, it = { beat: { shot }, clear, dur: 1 }, seen = peopleIn(S.set, S.seq, it, look);
        if (!on.every((r) => seen[r] && seen[r].x0 > -0.02 && seen[r].x1 < 1.02)) continue;
        const g = regionsOf(S.set, S.seq, it, look), f = Math.max(0.2, ...on.map((r) => facing(cam, r)));
        const size = Math.min(...list.map(regionOf).filter(Boolean).map((k) => area(g[k === 'left' || k === 'right' ? clear.side : k])));
        if (!top || size * f > top.score) top = { score: size * f, size, shot, g };
      }
      return top;
    };
    let plan = null;
    for (const side of wide ? [''] : ['right', 'left']) {
      const clear = { ...base, side }, shots = {}, got = [];
      const two = wide && roles.length > 1 ? best(roles.slice(0, 2), 'two', clear) : null;
      for (const r of roles) { const b = (two && roles.indexOf(r) < 2 ? two : null) || best([r], 'medium', clear); if (b) { shots[r] = b.shot; got.push(b); } }
      if (!got.length) continue;
      const size = Math.min(...got.map((b) => b.size));
      if (!plan || size > plan.size) plan = { size, clear, shots };
    }
    return plan;
  }
  // how squarely a camera sees somebody's face, 0 to 1
  function facing(cam, role) {
    const c = S.set.cameras[cam], m = roleMark(S.set, S.seq, role), dx = c.at[0] - m.at[0], dz = c.at[1] - m.at[1], a = (m.yaw ?? 180) * Math.PI / 180;
    return Math.max(0, (dx * Math.sin(a) + dz * Math.cos(a)) / (Math.hypot(dx, dz) || 1));
  }
  // `again` is the one that's up, planned over: somebody new has sat down.
  function raiseUp(again = null) {
    const L = S.live, N = again?.from || L.next;
    if (!again) L.next = null;
    const plan = planUp(N.list);
    L.up = null;
    if (!plan) return;
    S.seq.clear = true;
    const n0 = again?.n || (L.ups = (L.ups || 0) + 1), side = plan.clear.side, first = {};
    L.up = { ...plan, n: n0, from: N, t1: again?.t1 ?? t + N.secs, sting: N.sting, list: N.list.map((g, n) => ({ key: `up${n0}.${n}`, g: { ...g, ...(side && regionOf(g) !== 'low' ? { side } : {}) }, data: { ...S.data, ...S.cast, ...N.data }, first, last: first })) };
  }
  // The graphics up now, each in the part of the picture that's free in every shot it runs through.
  function upNow() {
    const L = S.live, U = L?.up;
    if (!U || t > U.t1) return [];
    const look = { aspect: aspectNow(), foot: footNow() }, key = `${look.aspect.toFixed(3)}|${look.foot.toFixed(3)}`;
    if (U.key !== key) {
      U.key = key;
      const all = Object.values(U.shots).map((shot) => regionsOf(S.set, S.seq, { beat: { shot }, clear: U.clear, dur: 1 }, look));
      for (const e of U.list) {
        const k = regionOf(e.g);
        let r = null;
        for (const g of all) {
          const b = g[k];
          if (!r) { r = { ...b }; continue; }
          const x1 = Math.min(r.x + r.w, b.x + b.w), y1 = Math.min(r.y + r.h, b.y + b.h);
          r.x = Math.max(r.x, b.x); r.y = Math.max(r.y, b.y); r.w = Math.max(0, x1 - r.x); r.h = Math.max(0, y1 - r.y);
        }
        e.rect = r;
      }
    }
    return U.list;
  }
  function pushLive(beat, { role = '', text = '', dur = 3, name = '' } = {}) {
    if (S.live.up && !beat.up) S.live.up = null;   // a picture that doesn't leave it room
    S.seq.beats.push(beat);
    const t0 = Math.max(t, S.tl.length ? S.tl[S.tl.length - 1].t0 + 0.01 : 0);
    S.tl.push({ i: S.seq.beats.length - 1, beat, role, text, spoken: !!(role && text), t0, dur, ...(beat.up ? { clear: beat.up } : {}), data: { ...S.data, ...S.cast, speaker: S.cast[role] || { name } } });
    if (S.tl.length > LIVE_KEEP * 2) { S.tl.splice(0, LIVE_KEEP); beatNow = -1; }
    t = t0;
    S.live.prev = beat.shot;
  }
  // ── following the direction track ──
  // A line as it airs is matched to the track's next beats that say it (a little way ahead, so a line the
  // track lost doesn't lose the rest); a stage direction or an ANIM to the next unspoken beat before the next
  // spoken one. What it finds is that beat with its roles turned into this stage's; nothing found, null, and
  // the stage reads the script as it always has.
  const TRACK_AHEAD = 12;
  const normLine = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function trackRole(r) {
    const T = S.live.track, def = T?.roles?.[r];
    if (!def) return '';
    return Object.keys(S.cast).find((k) => (def.npc && S.cast[k].id === def.npc) || S.cast[k].name === def.label) || (def.label ? seat(def.label) : '');
  }
  function trackBeat({ text = '', spoken = true } = {}) {
    const T = S.live.track;
    if (!T) return null;
    const want = normLine(text);
    for (let j = T.i; j < Math.min(T.beats.length, T.i + TRACK_AHEAD); j++) {
      const b = T.beats[j], says = (b.say?.lines || []).some((l) => normLine(l) === want);
      if (!spoken && b.say) return null;
      // a beat that only waits (a WAIT line) is nobody's direction
      if (spoken ? !says : !(b.act || b.face || b.pose)) continue;
      T.i = j + 1;
      return liveBeatOf(b);
    }
    return null;
  }
  function liveBeatOf(b) {
    const keyed = (o) => { if (!o) return null; const out = {}; for (const [r, v] of Object.entries(o)) { const k = trackRole(r); if (k) out[k] = v; } return Object.keys(out).length ? out : null; };
    const on = [].concat(b.shot?.on || []).map((r) => trackRole(r) || ((S.set.pieces || []).some((p) => p.pid === r) ? r : '')).filter(Boolean);
    const shot = b.shot?.cam && S.set.cameras?.[b.shot.cam] ? { ...b.shot, on, cut: b.shot.cut || 'cut' } : null;
    const face = keyed(b.face), pose = keyed(b.pose), act = keyed(b.act);
    return { shot, ...(face ? { face } : {}), ...(pose ? { pose } : {}), ...(act ? { act } : {}), ...(b.gfx?.length ? { gfx: b.gfx } : {}), ...(b.screens ? { screens: b.screens } : {}) };
  }
  // whoever's cast under a name, or a first name, or a surname: "Nguyen" finds "Captain Nguyen"
  function roleNamed(word) {
    const w = String(word || '').toLowerCase().split(/\s+/)[0];
    if (!w) return '';
    return Object.keys(S.cast).find((r) => String(S.cast[r].name || '').toLowerCase().split(/\s+/).includes(w)) || '';
  }
  // a framing on somebody from the camera that faces them best, or the whole set
  function shotOn(role, frame, move) {
    const mark = role ? roleMark(S.set, S.seq, role) : null, cams = Object.keys(S.set.cameras || {});
    if (!mark) return { cam: cams[0] || '', frame: frame === 'wide' ? 'full' : 'wide', on: [], move, cut: 'cut' };
    return { cam: camerasFacing(S.set, mark)[0]?.id || cams[0] || '', frame, on: [role], move, cut: 'cut' };
  }
  // (`dl`: how the broadcast says it's said, `mood` at `moodI`, the voice's own; and `excite`, which the booth sells)
  function liveLine(name, text, dl = null) {
    if (!S?.live || !text) return;
    const L = S.live, role = name ? seat(name, dl?.sex) : '', said = L.said.get(role) || 0, fresh = !!L.next && (!L.next.on || L.next.on === name);
    if (fresh) raiseUp();
    // somebody new gets a shot that's clear of the graphic too; with none to be had, it comes down
    if (L.up && role && !L.up.shots[role]) { raiseUp(L.up); if (!L.up?.shots[role]) L.up = null; }
    const U = L.up && t <= L.up.t1 ? L.up : null, upShot = U ? U.shots[role || L.prevRole] : null;
    // a CAM line in the script picked this shot; it holds for the line after it
    const dir = L.dir || L.floor;
    L.dir = null;
    // a line from nobody on the set (the crowd laughing, applause) holds on whoever just spoke, whose voice is
    // often still going: the whole set is framed on the desk, and from the star he's out of it
    const hold = !role && !dir && L.prevRole && S.cast[L.prevRole] && L.prev?.on?.includes(L.prevRole);
    // the track's beat for this line, where it has one, is the direction: its shot, faces, poses and acts
    const tb = trackBeat({ text });
    // THE SAME SHOT GOES ON: the same person still talking (up to three lines, then another angle on
    // them), a line from nobody on the set, or the announcer over the whole set again. A new beat would
    // restart the camera's move, which on the same camera is a jump; the beat on air is lengthened instead.
    const onAir = S.tl[S.tl.length - 1];
    const goOn = upShot ? !fresh && role && role === onAir?.role && onAir.beat?.up === U.clear : !dir && !tb && onAir && onAir.beat?.shot && (
      (role && role === onAir.role && L.prev?.on?.includes(role) && (L.run || 0) < 3)
      || (!role && (hold || (L.prev?.frame === 'full' && !onAir.role))));
    const face0 = role && ((dl?.mood && { m: dl.mood, i: dl.moodI }) || moodOfSpeech(text) || (!L.moods.has(role) && L.after.get(role)));
    const effort = dl?.excite || dl?.voice ? 0 : effortFromLine(text);
    if (goOn) {
      L.run = (L.run || 0) + 1;
      const k = kOf(onAir, t), secs = lineSeconds(text);
      onAir.ext = { t1: t, k0: Math.min(k, 0.97), dur: secs };
      onAir.dur = (t - onAir.t0) + secs;
      if (face0) onAir.beat.face = { ...(onAir.beat.face || {}), [role]: face0 };
      // (a line with no mood of its own leaves the last one's behind, for the mood they're standing in, or none)
      else if (role && onAir.beat.face?.[role]) { const { [role]: gone, ...rest } = onAir.beat.face; onAir.beat.face = rest; }
      if (role) { L.after.delete(role); L.said.set(role, said + 1); lips.set(role, { track: textTrack(text), t0: performance.now(), effort }); }
      L.n++;
      return;
    }
    L.run = 0;
    const shot = upShot ? { ...upShot, ...(fresh && U.sting ? { cut: 'sting' } : {}) } : dir ? { ...dir, on: dir.on.length || dir.frame === 'full' ? dir.on : role ? [role] : [] }
      : hold ? { ...L.prev, move: 'none', cut: 'cut' } : autoShot(S.set, S.seq, role, { prev: L.prev, prevRole: L.prevRole, said, n: L.n++ });
    // his name goes up on his first line, or on the next one that has the foot of the picture free (a guest's own
    // card is his name)
    const low = !!U?.list.some((it) => ['name', 'low'].includes(regionOf(it.g))), first = role && !low && (!said || !!L.due?.has(role));
    if (role && low && !said && !L.looks.get(name)?.later) (L.due ??= new Set()).add(role); else if (first) L.due?.delete(role);
    // the face it's said with: a shout or a "?!" says so itself; otherwise the feeling of the stage direction
    // just before it ("Gil sighs."), for somebody with no MOOD of their own on
    const face = face0;
    if (role) L.after.delete(role);
    const beat = { id: `l${++L.k}`, shot, ...(upShot ? { up: U.clear, ...(U.sting ? { stingText: U.sting } : {}) } : {}), ...(face ? { face: { [role]: face } } : {}), ...(role ? { say: { role, lines: [text] } } : {}), gfx: first && L.supers ? [{ kind: 'lower', text: S.cast[role]?.billed || '{speaker.name}', sub: S.cast[role]?.title || S.data.show || '', at: 0.4, for: 4.5 }] : [] };
    if (tb) { if (tb.shot && !upShot) beat.shot = tb.shot; for (const k of ['face', 'pose', 'act', 'screens']) if (tb[k]) beat[k] = k === 'face' ? { ...beat.face, ...tb.face } : tb[k]; if (tb.gfx) beat.gfx = [...beat.gfx, ...tb.gfx]; }
    pushLive(beat, { role, text, dur: lineSeconds(text), name });
    if (role) { L.said.set(role, said + 1); lips.set(role, { track: textTrack(text), t0: performance.now(), effort }); }
    L.prevRole = role || L.prevRole;
  }
  // A walk's step, by the clock: the walking mark moved that far along its path, up or down with its points'
  // lift (the step onto the deck), and turned the way he's going. At the end he's on the mark he was walking
  // to, and turns from there to face its way, or sits if it's a seat.
  function stepWalk(role) {
    const id = S.seq.roles[role]?.mark, m = S.set.marks[id], w = m?.walk;
    if (!w) return;
    let d = Math.max(0, (performance.now() - w.t0) / 1000) * WALK_MS;
    w.walked = d;
    for (let i = 1; i < w.path.length; i++) {
      const a = w.path[i - 1], b = w.path[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d <= len) {
        const k = len ? d / len : 1;
        m.at = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k];
        m.lift = (a[2] || 0) + ((b[2] || 0) - (a[2] || 0)) * k;
        if (len > 1e-3) m.yaw = Math.atan2(b[0] - a[0], b[1] - a[1]) * 180 / Math.PI;
        return;
      }
      d -= len;
    }
    S.seq.roles[role].mark = w.to;
    delete S.set.marks[id];
  }
  // Whether a speaker is somebody the stage was given, look and all. One it wasn't would be seated as a
  // stranger with a rolled face, so the TV asks for the cast again (tv-stage.js onStranger).
  function liveKnows(name) {
    if (!S?.live || !name) return true;
    name = S.live.billed?.get(String(name).toLowerCase()) || name;
    if (S.live.looks.has(name)) return true;
    const r = Object.keys(S.cast).find((k) => S.cast[k].name === name) || (!/\s/.test(String(name).trim()) && roleNamed(name));
    return !!r && !String(S.cast[r]?.id || '').startsWith('viewer:');
  }
  // The show moves somebody (plugins/broadcast _block): 'standup' to the set's monologue mark (the mark with
  // `standup`, out of the free seats), 'seat' back to the one they were given. The cue comes with the line
  // they say there, which has already cut to where they were, so that beat's shot is redone on where they are.
  function liveBlock(name, to, { cut = true } = {}) {
    if (!S?.live || !name) return;
    const L = S.live, role = seat(name), r = role ? S.seq.roles[role] : null;
    if (!r) return;
    const stand = Object.keys(S.set.marks || {}).find((m) => S.set.marks[m].standup);
    if (!L.home.has(role)) L.home.set(role, r.mark);
    const walking = S.set.marks[r.mark]?.walk, now = walking ? walking.to : r.mark;
    // The walk-on: from the start of the stand-up mark's `from` path (behind the curtain) along it to the
    // mark. Already there, or on his way, it's nothing; tuning in late, or with no path, he's just there.
    if (to === 'walkon') {
      const m = stand ? S.set.marks[stand] : null;
      if (now === stand) return;
      if (!cut || !m?.from?.length) { liveBlock(name, 'standup', { cut }); return; }
      startWalk(role, [...m.from, m.at], stand, m);
      // the announcer's lower third gives way to his, which then isn't shown again on his first line
      const at = S.tl[S.tl.length - 1].t0;
      for (const it of S.tl.slice(0, -1)) for (const g of it.beat.gfx || []) {
        const from = it.t0 + (g.at || 0);
        // one due to start after the cut (0.4 s into the announcer's line) never shows; `for: 0` would mean the beat's length
        if (g.kind === 'lower' && (g.for ? from + g.for : it.t0 + it.dur) > at) g.for = Math.max(1e-3, at - from);
      }
      if (L.supers) S.tl[S.tl.length - 1].beat.gfx = [{ kind: 'lower', text: '{speaker.name}', sub: S.cast[role]?.title || S.data.show || '', at: 0.8, for: 3.6 }];
      L.said.set(role, (L.said.get(role) || 0) + 1);
      return;
    }
    const want = to === 'standup' ? stand : L.home.get(role);
    if (!want || want === now) return;
    // Back to his seat by the set's route from where he is (the seat mark's `via`, keyed by the mark he's
    // leaving: the star to the desk goes along the front of the deck, up its step and round behind the desk)
    const via = S.set.marks[want]?.via?.[now];
    if (cut && !walking && via?.length) { startWalk(role, [S.set.marks[now].at, ...via, S.set.marks[want].at], want, null); return; }
    if (walking) delete S.set.marks[r.mark];   // cut off mid-walk: he's simply there
    r.mark = want;
    turned.delete(role);
    if (!cut) return;
    const shot = shotOn(role, 'medium', 'none'), last = S.tl[S.tl.length - 1];
    if (last?.role === role) last.beat.shot = shot;
    else pushLive({ id: `l${++L.k}`, shot, gfx: [] }, { dur: 1.6 });
    L.prev = shot;
  }
  // A script's MARK, MOOD or ANIM line (the server's `staging` overlay, bsm-format.md):
  //   mark  walks them to that mark of the set, or puts them there when there's no camera on it yet
  //   mood  the face they keep from now on, until another; 'neutral' clears it
  //   anim  one act or clip by name, played as its own beat, with no words to read it from
  // A mark the set doesn't have, a mood that isn't one or a name nobody's cast under is nothing.
  // The stage's dressing changed (a SCENE, PROP or STRIKE line, or a beat's `dress`): the set is drawn
  // again with it, its own pieces and marks as they are and the environment's and props' laid on.
  let dressKey = '';
  function redress(dress) {
    const key = JSON.stringify(dress || {});
    if (!S || key === dressKey) return;
    dressKey = key;
    S.set = dressSet(S.set, dress || {}, (k) => SET_PIECES[k]?.make);
    const m = buildSet(S.set);
    R.setRoom(m.room, () => blank);
    S.lamps = m.lamps; S.wall = m.wall; wallKey = '';
  }
  function liveStaging({ name, mark, mood, i, anim, dress, screens } = {}) {
    if (S?.live && dress) { S.live.dress = applyDress(S.live.dress || {}, dress); redress(S.live.dress); return; }
    // SCREEN: what a booth's screens show from now on (paintWall lays them over the set's and the beat's)
    if (S?.live && screens) { S.set = { ...S.set, screens: { ...(S.set.screens || {}), ...screens } }; wallKey = ''; return; }
    if (!S?.live || !name) return;
    const L = S.live, role = seat(name), r = role ? S.seq.roles[role] : null;
    if (!r) return;
    if (mood && isMood(mood)) { L.after.delete(role); if (mood === 'neutral') L.moods.delete(role); else L.moods.set(role, { m: mood, i }); }
    // a mark somebody else is on (or walking to) is theirs: two bodies on one spot is worse than nobody moving
    const taken = (m) => Object.entries(S.seq.roles).some(([k, v]) => k !== role && (v.mark === m || S.set.marks[v.mark]?.walk?.to === m));
    if (mark && S.set.marks?.[mark] && !S.set.marks[mark].walk && !taken(mark)) {
      const walking = S.set.marks[r.mark]?.walk, now = walking ? walking.to : r.mark;
      if (now !== mark) {
        if (!L.home.has(role)) L.home.set(role, now);
        const from = S.set.marks[now], via = S.set.marks[mark].via?.[now];
        if (!walking && from) startWalk(role, [from.at, ...(via || []), S.set.marks[mark].at], mark, S.set.marks[mark]);
        else { if (walking) delete S.set.marks[r.mark]; r.mark = mark; turned.delete(role); }
      }
    }
    // an act by its own name (npc-acts.js) or one of the Studio's (sequence.js ACTS), in any case
    const act = actNamed(anim);
    if (act) {
      const clip = actClipFor(act, roleMark(S.set, S.seq, role)?.pose);
      if (!clip) return;
      const shot = L.dir || L.prev || shotOn(role, 'medium', 'none');
      const tb = trackBeat({ spoken: false });
      pushLive({ id: `l${++L.k}`, shot: tb?.shot || shot, act: tb?.act || { [role]: act }, ...(tb?.face ? { face: tb.face } : {}), ...(tb?.pose ? { pose: tb.pose } : {}), gfx: [] }, { role, dur: Math.min(6, Math.max(2.5, clipOnce(clip) || clipDur(clip))), name });
      L.prevRole = role;
    }
  }
  // A walk along `path` ([x, z] or [x, z, lift] points, from where he is to the mark `to`) on a mark of its own
  // that moves (stepWalk), so a shot on him follows him; cut to a wide one from the camera that faces `face`
  // best (the walk-on's mark), or the middle of the route.
  function startWalk(role, path, to, face) {
    const L = S.live, r = S.seq.roles[role], pts = path.map((p) => [+p[0], +p[1], +(p[2] ?? 0)]);
    const lift0 = S.set.marks[r.mark]?.lift || 0;
    if (!path[0][2] && lift0) pts[0][2] = lift0;
    const end = S.set.marks[to];
    if (end?.lift && !(path[path.length - 1][2])) pts[pts.length - 1][2] = end.lift;
    const id = `~walk:${role}`;
    S.set.marks[id] = { at: [pts[0][0], pts[0][1]], lift: pts[0][2], yaw: end?.yaw ?? 180, pose: 'stand', walk: { path: pts, role, to, t0: performance.now(), walked: 0 } };
    r.mark = id;
    turned.delete(role);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    const mid = pts[Math.floor(pts.length / 2)], aim = face || { at: [mid[0], mid[1]], yaw: 180 };
    const cam = camerasFacing(S.set, aim)[0]?.id || Object.keys(S.set.cameras || {})[0] || '', shot = { cam, frame: 'wide', on: [role], move: 'none', cut: 'cut' };
    pushLive({ id: `l${++L.k}`, shot, gfx: [] }, { role, dur: len / WALK_MS + 1.2 });
    L.prev = shot;
  }
  // A stage direction as it airs, "Neil slams his fist on the table.": true if it's somebody on the set,
  // who then does it while the camera does what the words say (directionOf).
  function liveAct(line) {
    if (!S?.live || !line) return false;
    const L = S.live, names = [...new Set([...L.looks.keys(), ...Object.values(S.cast).map((c) => c.name)])].filter(Boolean);
    const name = speakerOf(line, names);
    if (!name) return false;
    const role = seat(name);
    if (!role) return false;
    const rest = line.slice(name.length + 1), { act, shot: dir } = directionOf(rest);
    // the face the words give it ("glares", "sighs"): on this beat, and on their next line
    const mood = moodOfLine(rest);
    if (mood) L.after.set(role, mood);
    const shot = dir ? shotOn(roleNamed(dir.toward) || role, dir.frame, dir.move) : L.dir || L.prev || shotOn(role, 'medium', 'drift');
    if (!dir) L.dir = null;
    // a dropped camera lies on the floor for every line after it, until a CAM line picks it up
    if (dir?.move === 'drop') L.floor = { ...shot, move: 'floor' };
    const clip = act && actClipFor(act, roleMark(S.set, S.seq, role)?.pose);
    const tb = trackBeat({ spoken: false });
    pushLive({ id: `l${++L.k}`, shot: tb?.shot || shot, ...(act ? { act: { [role]: act } } : {}), ...(mood ? { face: { [role]: mood } } : {}), ...(tb?.act ? { act: tb.act } : {}), ...(tb?.face ? { face: tb.face } : {}), ...(tb?.pose ? { pose: tb.pose } : {}), gfx: [] }, { role, dur: clip ? Math.min(6, Math.max(2.5, clipOnce(clip) || clipDur(clip))) : 3, name });
    L.prevRole = role;
    return true;
  }
  // A narrator line that is only the camera ("The camera slowly pulls back from the apartment."): never read
  // or shown (tv.js), it's the picture doing it. The move plays as its own beat, and the line after it holds
  // the framing the move ended on. A fade out dips to black and the next line comes back up out of it.
  function liveCamera(line) {
    if (!S?.live || !line) return;
    const L = S.live, c = cameraOf(line), named = roleNamed(c.on), who = named || L.prevRole || '';
    const base = c.move === 'pan' || c.move === 'crane' || (c.frame === 'wide' && !named) ? shotOn('', 'wide', c.move) : shotOn(who, c.frame, c.move);
    const shot = { ...base, cut: c.cut };
    pushLive({ id: `l${++L.k}`, shot, gfx: [] }, { dur: c.out ? 2.2 : 3 });
    if (c.move === 'drop') L.floor = { ...shot, move: 'floor', cut: 'cut' };
    L.dir = c.out ? { ...shotOn(who, 'medium', 'drift'), cut: 'dip' } : { ...shot, move: 'none', cut: 'cut' };
  }
  // A CAM line from the script, "CAM — 3 — SWING to Nguyen in the corner": the next shot is that one.
  // A set with fewer cameras than the script counts takes them round again.
  // Facts that change as the show airs (the score a film's tournament is at): the wall reads them now
  function liveData(patch) {
    if (!S?.live || !patch) return;
    Object.assign(S.data, patch);
    const last = S.tl[S.tl.length - 1];
    if (last) last.data = { ...last.data, ...patch };
    wallKey = '';
  }
  // A title card that aired (tv-stage.js): from now on it's what the set's screen shows, as a still of
  // `w` by `h` that rolls now and then. A set with a bank of screens keeps its own.
  function liveCard(img, w, h) {
    if (!S?.live || !img || !(w > 0) || !(h > 0)) return;
    // a card comes up out of black, as a show's opening fades in on its logo
    S.live.card = { img, w, h, at: performance.now() };
    wallKey = '';
  }
  function paintCard(now) {
    const up = Math.min(1, Math.max(0, (now - (S.live.card.at || 0)) / 1400));
    if (up >= 1 && now - lastWall < WALL_MS * 2 && wallKey === 'card') return;
    wallKey = 'card'; lastWall = now;
    const { img, w, h } = S.live.card, c = wallCanvas.getContext('2d'), W = wallCanvas.width, H = wallCanvas.height;
    // the canvas is stretched over the screen, so the card is fitted to the screen's shape, not the canvas's
    const k = (w / h) / (S.wall.aspect || W / H), dw = k <= 1 ? W * k : W, dh = k <= 1 ? H : H / k, x = (W - dw) / 2, y = (H - dh) / 2;
    // every eleven seconds the picture loses its hold for a moment and rolls
    const ph = (now / 1000) % 11, roll = ph > 10.2 ? ((ph - 10.2) / 0.8) * dh : 0;
    c.fillStyle = '#000'; c.fillRect(0, 0, W, H);
    c.globalAlpha = up;
    try { c.drawImage(img, x, y + roll, dw, dh); if (roll) c.drawImage(img, x, y + roll - dh, dw, dh); } catch { /* a lost image */ }
    c.globalAlpha = 1;
    // a faint bar of brighter lines climbing it, as a tube has
    const bar = H - ((now / 40) % (H * 1.6));
    c.fillStyle = 'rgba(255,255,255,0.05)'; c.fillRect(x, bar, dw, H * 0.12);
    R.setLive(wallCanvas);
  }
  function liveDirection(label) {
    if (!S?.live) return;
    const c = parseCamLabel(label);
    if (!c) return;
    const cams = Object.keys(S.set.cameras || {});
    if (!cams.length) return;
    const n = parseInt(c.cam.slice(3), 10) || 1, cam = S.set.cameras[c.cam] ? c.cam : cams[(n - 1) % cams.length];
    // what it's on: people by name, or a prop on the stage by its id (PROP lines); two for a two-shot or a shoulder
    const propNamed = (w) => (S.set.pieces || []).find((p) => p.pid && String(p.pid).toLowerCase() === String(w || '').toLowerCase())?.pid || '';
    const on = (c.ons || (c.on ? [c.on] : [])).map((w) => roleNamed(w) || propNamed(w)).filter(Boolean);
    const who = on[0] || '', frame = c.frame === 'wide' && !who ? 'full' : c.frame;
    S.live.dir = { cam, frame, move: c.move, on, cut: 'cut', ...(c.speed ? { speed: c.speed } : {}) };
    S.live.floor = null;
    // a move the audience should see happen goes up now, before anybody speaks
    // and the line after it holds the shot still rather than doing the move again
    if (['whip', 'snap', 'pull'].includes(c.move)) {
      pushLive({ id: `l${++S.live.k}`, shot: S.live.dir, gfx: [] }, { dur: 1.6 });
      S.live.dir = { ...S.live.dir, move: 'none' };
    }
  }
  // the clip an act or a clip name plays for somebody sitting or standing; an act they can't do there is null
  function actClipFor(act, pose = 'sit') {
    if (!act || act === 'auto') return null;
    return NPC_ACTS.includes(act) ? actClip(act, pose) : act;
  }

  // the set's own graphics: `graphics` names a look in sequence-gfx.css, tinted by the brand's colour
  function lookGfx(set) {
    const look = set?.graphics || "", el = gfx.root;
    if (look) el.dataset.look = look; else delete el.dataset.look;
    const c = look ? String(set?.brand?.colour || "") : "";
    if (/^#[0-9a-f]{3,8}$/i.test(c)) el.style.setProperty("--sq-accent", c); else el.style.removeProperty("--sq-accent");
  }
  // A staged sequence (client/shared/stage-action.js: an action scene, a film) blocks its own people and may change
  // sets. Its half of the player is sequence-action.js, fetched the first time one's loaded; till it's here the
  // picture is the set with nobody on it. `sets` is every set it uses, id → set.
  let act = null, actMod = null, F = null, over = 0;
  const actReady = () => import('./sequence-action.js').then((m) => { actMod = m; return m; });
  function startAction() {
    if (!S?.staged || !actMod) return;
    act ??= actMod.createAction({ R, phone });
    S.cast = actMod.castFromRoles(S.seq.roles, S.cast);
    S.tl = timeline(S.seq, S.data, { cast: S.cast, seed: S.seed });
    act.load(S.seq, S.sets, S.tl, S.cast);
    S.act = act; S.built = new Map();
    // the cast asked for ahead, so nobody steps onto the set late
    for (const [r, c] of Object.entries(S.cast)) if (S.seq.roles[r]) for (const figure of act.figuresOf(r, c)) builtAhead({ id: c.id, at: [0, 3], yaw: 0, pose: 'stand', lift: 0, sculpt: true, sex: c.sex, figure, dress: c.dress || '' });
    beatNow = -1;
  }
  // The set beat `i` plays on, as it's dressed by then, built once and kept.
  function setFor(i) {
    const id = S.act.setIdOf(i), dress = dressAt(S.seq.beats.map((b, j) => (S.act.setIdOf(j) === id ? b : {})), i), key = `${id}|${JSON.stringify(dress || {})}`;
    let e = S.built.get(key);
    if (!e && S.sets[id]) {
      const set = Object.keys(dress || {}).length ? dressSet(S.sets[id], dress, (k) => SET_PIECES[k]?.make) : S.sets[id];
      S.built.set(key, e = { key, id, set, m: buildSet(set) });
      if (S.built.size > 10) S.built.delete(S.built.keys().next().value);
    }
    return e;
  }
  function toSet(i) {
    const e = setFor(i);
    if (!e || S.on === e) return;
    S.on = e;
    R.setRoom(e.m.room, () => blank);
    S.set = e.set; S.lamps = e.m.lamps; S.wall = e.m.wall; wallKey = '';
    canvas.style.filter = veil.style.filter = onAir && e.set?.picture === 'mono' ? MONO : '';
    lookGfx(e.set);
  }
  // the set after this one, built and on the card before the cut to it
  function readyNext(it) {
    const n = S.act.nextSet(it.i, t);
    if (!n || n.in > 6 || S.asked === n.i) return;
    S.asked = n.i;
    const e = setFor(n.i);
    if (e && e !== S.on) R.prepareRoom(e.m.room, () => blank);
  }
  function load({ seq, set, sets = null, cast = {}, data = {}, seed = '' }) {
    act?.stopBeds(); act?.clear(); F = null; over = 0;
    if (footSet) { footSet = ''; host.style.removeProperty('--sq-foot'); }
    // (a film brings its own numbers for its graphics, `data` on the sequence)
    if (seq.data) data = { ...seq.data, ...data };
    const m = buildSet(set);
    // a set shot in black and white (`picture: 'mono'`): the whole frame, the dissolve under it included.
    // A filter on the canvas, so it costs the renderer nothing, and a copy of the frame (page-paint.js grab)
    // takes the canvas's filter with it.
    canvas.style.filter = veil.style.filter = onAir && set?.picture === 'mono' ? MONO : '';
    R.setRoom(m.room, () => blank);
    R.setScreen(blank);
    // somebody the broadcast names but the world doesn't hold (the booth's callers, a news anchor) comes with
    // no id, and the face and clothes are rolled off the id: give them their name's, or two of them are twins
    cast = Object.fromEntries(Object.entries(cast).map(([r, c]) => [r, c && !c.id && c.name ? { ...c, id: `viewer:${c.name}` } : c]));
    S = { seq, set, cast, data, seed, lamps: m.lamps, wall: m.wall, tl: timeline(seq, data, { cast, seed }), sets: { [seq.set || set?.id || 'set']: set, ...(sets || {}) }, staged: isStaged(seq) };
    dressKey = JSON.stringify(set?.dress || {});
    lookGfx(set);
    turned.clear(); lips.clear(); gfx.clear(); places.clear();
    t = 0; beatNow = -1; wallKey = ''; cueLimit = mode === 'cued' ? 0 : Infinity;
    // asked for ahead, built in a worker (figure-ahead.js): built here, each was a quarter of a second, all in one frame
    if (S.staged) { if (actMod) startAction(); else actReady().then(startAction); return S; }
    for (const r of bodiesAt(null)) builtAhead(r);
    return S;
  }
  // new data on the same sequence (the sample changed in the Studio): the lines may be different
  function setData(data) { if (!S) return; places.clear(); S.data = data; S.tl = timeline(S.seq, data, { cast: S.cast, seed: S.seed }); if (S.act) S.act.load(S.seq, S.sets, S.tl, S.cast); wallKey = ''; gfx.clear(); }

  const roles = () => Object.keys(S.seq.roles || {});
  // The people, each on their mark, turned a little to whoever's talking.
  // Where each one looks: the one talking looks down the lens, the rest at the one talking. A beat's
  // `look` ({ role: 'camera' | another role | 'none' }) says otherwise for that beat.
  const headOf = (m) => [m.at[0], (+m.lift || 0) + ((m.pose || 'sit') === 'sit' ? 1.15 : 1.55), m.at[1]];
  function watchFor(r, it, eye) {
    const told = it?.beat.look?.[r], speaker = it?.role;
    // nobody talking: to the lens, never off at nothing
    const aim = told || (!speaker || speaker === r ? 'camera' : speaker);
    if (!aim || aim === 'none') return null;
    if (aim === 'camera') return eye || null;
    const m = aim !== r ? roleMark(S.set, S.seq, aim) : null;
    return m && !m.walk ? headOf(m) : null;
  }
  // where each role was last drawn and what their pose was built on, for the Studio's pose editor
  const seen = new Map();
  // Whether this body's figure is built, asked for if it isn't. Nothing's posed: `ready` hears the key and says no.
  // ⚠ NEVER figurePeople()[0].key FOR THIS. Posing somebody stands them on their soles, which are read off the finished
  // figure, so only asking built them all here and the worker had nothing to do: 0.8 s of a TV coming on (2026-12-29).
  function builtAhead(body) {
    let built = false;
    figurePeople(SET_FRAME, [body], 0, { level: phone ? 'lite' : 'hd', ready: (key) => { built = figureAhead(key); return false; } });
    return built;
  }
  function bodiesAt(it, eye = null) {
    const out = [];
    for (const r of roles()) {
      if (roleMark(S.set, S.seq, r)?.walk) stepWalk(r);
      const mark = roleMark(S.set, S.seq, r), who = S.cast[r];
      if (!mark || !who) continue;
      // walking on: along his path, facing the way he's going, the walk clip paced by the ground covered
      if (mark.walk) {
        const yaw = (mark.yaw ?? 180) * Math.PI / 180;
        turned.set(r, yaw);
        out.push({ id: who.id, at: [...mark.at], yaw, pose: 'stand', lift: +mark.lift || 0, sculpt: true, sex: who.sex, figure: who.figure, dress: who.dress || '', mouth: mouthOf(r), clip: 'walk', walked: mark.walk.walked });
        continue;
      }
      const base = (mark.yaw ?? 180) * Math.PI / 180;
      let want = base;
      const speaker = it?.role, sm = speaker && speaker !== r ? roleMark(S.set, S.seq, speaker) : null;
      if (sm) want = base + wrapAngle(Math.atan2(sm.at[0] - mark.at[0], sm.at[1] - mark.at[1]) - base) * (S.seq.clear ? 0.42 : 0.6);
      // somebody answering the person beside them turns a little their way
      const tm = speaker === r && it.beat.look?.[r] && it.beat.look[r] !== 'camera' ? roleMark(S.set, S.seq, it.beat.look[r]) : null;
      if (tm && !tm.walk) want = base + wrapAngle(Math.atan2(tm.at[0] - mark.at[0], tm.at[1] - mark.at[1]) - base) * 0.3;
      // cut to somebody as they start to talk, and they've already turned round
      if (S.seq.clear && speaker === r && facedAt.get(r) !== it.i) { facedAt.set(r, it.i); if (it.beat.shot?.cut !== 'none') turned.set(r, want); }
      const yaw = (turned.get(r) ?? want);
      const next = yaw + wrapAngle(want - yaw) * TURN_K;
      turned.set(r, next);
      // an act starts its clip at the head of the beat, so a slam lands once rather than wherever the clock was
      const clip = actClipFor(it?.beat.act?.[r] || mark.act, mark.pose || 'sit'), into = Math.max(0, t - (it?.t0 || 0));
      const phase = clip ? (clipOnce(clip) ? Math.min(0.999, into / clipOnce(clip)) : into / clipDur(clip)) : undefined;
      // keyed by hand on this beat (`beat.pose[role]`): the keys laid on the act's clip, or on its first frame held still
      const track = it?.beat.pose?.[r], baseClip = clip || ((mark.pose || 'sit') === 'sit' ? 'sit' : 'idle');
      const k = it ? Math.max(0, Math.min(1, into / Math.max(0.01, it.dur))) : 0, basePhase = track?.base === 'still' ? 0 : phase ?? t / clipDur(baseClip);
      const posed = track?.keys?.length ? actorPoseSkin(layPose(actorPoseAt(baseClip, basePhase), sampleTrack(track, k), RIG)) : null;
      seen.set(r, { at: mark.at, yaw: next, lift: +mark.lift || 0, pose: mark.pose || 'sit', base: baseClip, basePhase, k, track: track || null });
      out.push({ ...(posed ? { posed } : {}), onAir: true, id: who.id, at: mark.at, yaw: next, pose: mark.pose || 'sit', lift: +mark.lift || 0, table: mark.table || null, surfaces: mark.surfaces || null, sculpt: true, sex: who.sex, figure: who.figure, dress: who.dress || '', mouth: mouthOf(r), ...((w) => w ? { watch: w, watchHold: true } : { gaze: [0, 0.06] })(watchFor(r, it, eye)), ...(clip ? { clip, phase } : {}), ...((m) => (m ? { mood: m } : {}))(moodSpec(it?.beat.face?.[r]) || moodSpec(S.live?.moods.get(r))) });
    }
    return out;
  }
  function mouthOf(role) {
    const l = lips.get(role);
    if (!l) return null;
    const m = mouthAt(l.track, (performance.now() - l.t0) / 1000);
    if (!m && performance.now() > l.t0) lips.delete(role);
    // (how hard it's said, for the eyes and jaw, and the host's share of the beats on its stressed words)
    return m ? { ...m, ...(l.effort ? { effort: l.effort } : {}), ...(beats !== 1 ? { beatK: beats } : {}) } : null;
  }

  // (A show's direction track, `airs`, is said as hard as its words are; a desk's own sequence isn't, tv.js effortOf.)
  // A line starting: voiced, with its mouth off the voice's own timing, or off the letters without it.
  function voiceLine(it) {
    if (!it.text || !it.role && !speak) return;
    const trace = [], res = speak ? speak(it, trace) : null;
    lips.set(it.role, { track: trace.length ? mouthTrack(trace) : textTrack(it.text), t0: performance.now() + (res?.delay || 0) * 1000, effort: S.seq.airs && !it.excite ? effortFromLine(it.text) : 0 });
    // a voice runs at its own pace, so the beat waits for it
    const said = res ? res.duration + (res.lead || 0) : 0;   // (lead: SIBYL's head start)
    if (mode === 'clock' && said > it.dur) {
      const more = said + 0.2 - it.dur;
      it.dur += more;
      for (const later of S.tl) if (later.t0 > it.t0) later.t0 += more;
    }
  }

  function enterBeat(i) {
    const it = S.tl[i], cut = it.beat.shot?.cut || 'cut', ms = CUTS[cut]?.ms || 0;
    if (cut === 'sting' && !matchMedia('(prefers-reduced-motion: reduce)').matches) startSting(it, ms, beatNow < 0);
    else if (ms && beatNow >= 0 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      if (cut === 'dip') trans = { cut, from: performance.now(), ms };
      else {
        veil.width = canvas.width; veil.height = canvas.height;
        veil.getContext('2d').drawImage(pic(), 0, 0, veil.width, veil.height);
        trans = { cut, from: performance.now(), ms };
      }
    }
    beatNow = i;
    // a sequence's beats carry the dressing changes (sequenceFromBsm): the stage as it's dressed by this beat
    if (S.act) toSet(it.i);
    else if (!S.live && S.seq.beats.some((b) => b.dress)) redress(dressAt(S.seq.beats, it.i));
    if (mode === 'clock' && playing) voiceLine(it);
    onBeat?.(it, i);
    // a beat that rolls a clip (sequence.js `roll`): the feed runs it, and a box on `feed` shows it
    if (it.roll) onRoll?.(it.roll, it);
  }

  // The show's own sting: slabs in the set's colours cross the picture with its name on them, and what was up is
  // held under them until they've covered it. At the head of a segment that's whatever the TV had on, seen past a
  // canvas that isn't showing yet. Moved by `left` and `width`, not a transform: a TV in GLASS copies the page
  // with page-paint.js, which draws none.
  let sting = null;
  function startSting(it, ms, head) {
    if (!sting) {
      sting = document.createElement('div');
      sting.className = 'sq-sting';
      sting.innerHTML = '<i></i><i></i><i></i><b></b>';
      gfx.root.appendChild(sting);
    }
    sting.lastChild.textContent = fill(it.beat.stingText || S.seq.stingText || '{show}', it.data);
    sting.style.display = '';
    if (head) canvas.style.visibility = 'hidden';
    else { veil.width = canvas.width; veil.height = canvas.height; veil.getContext('2d').drawImage(pic(), 0, 0, veil.width, veil.height); veil.style.opacity = '1'; }
    trans = { cut: 'sting', from: performance.now(), ms };
  }
  function endSting() { canvas.style.visibility = ''; if (sting) sting.style.display = 'none'; }
  const easeIO = (x) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
  function drawSting(k) {
    // over by 0.42, held till 0.58, off by 1: each slab a little behind the one before
    [...sting.children].slice(0, 3).forEach((e, n) => {
      const a = easeIO((k - n * 0.05) / 0.32), b = easeIO((k - 0.56 - n * 0.05) / 0.32);
      e.style.left = `${(b * 118 - 9).toFixed(2)}%`; e.style.width = `${(Math.max(0, a - b) * 118).toFixed(2)}%`;
    });
    sting.lastChild.style.opacity = String(k > 0.3 && k < 0.68 ? 1 : 0);
    if (k > 0.48) { canvas.style.visibility = ''; veil.style.opacity = '0'; }
  }
  function drawTransition(now) {
    if (!trans) return;
    const k = Math.min(1, (now - trans.from) / trans.ms);
    if (trans.cut === 'sting') { drawSting(k); if (k >= 1) { trans = null; endSting(); } return; }
    if (trans.cut === 'dip') black.style.opacity = String(1 - Math.abs(k * 2 - 1));
    else if (trans.cut === 'wipe') { veil.style.opacity = '1'; veil.style.clipPath = `inset(0 0 0 ${k * 100}%)`; } else { veil.style.opacity = String(1 - k); veil.style.clipPath = ''; }
    if (k >= 1) { trans = null; black.style.opacity = '0'; veil.style.opacity = '0'; veil.style.clipPath = ''; }
  }

  // What's on the wall: `feed` is the programme, `list` a list off the data, anything else the show's own title.
  function paintWall(it, now) {
    if (!S.wall) return;
    // a booth's bank of screens (set-mesh.js screen_bank): one atlas, each screen showing what the show asks
    if (S.wall.bank) {
      const d = it?.data || S.data, screens = { ...(S.set.screens || {}), ...(S.seq.screens || {}), ...(it?.beat.screens || {}) };
      const title = fill(it?.beat.wallText || S.seq.wallText || '{show}', d), sub = fill(S.seq.wallSub || '', d);
      const key = `bank|${JSON.stringify(screens)}|${title}|${sub}`;
      if (key === wallKey && !(S.bankMoves && now - lastWall > 250)) return;
      wallKey = key; lastWall = now;
      S.bankMoves = paintBank(wallCanvas, { screens, brand: S.set.brand || {}, show: fill('{show}', d) || S.set.brand?.name || '', title, sub, ticker: fill(S.seq.ticker || S.set.ticker || d.ticker || '', d), d, now });
      R.setLive(wallCanvas);
      return;
    }
    if (S.live?.card) { paintCard(now); return; }
    const src = it?.beat.wall || S.seq.wall || 'brand';
    if (src === 'feed') {
      const f = feed?.();
      if (now - lastWall < WALL_MS && wallKey === 'feed') return;
      lastWall = now;
      const c = wallCanvas.getContext('2d');
      if (f && f.width) { try { c.drawImage(f, 0, 0, wallCanvas.width, wallCanvas.height); } catch { /* a lost context */ } } else if (wallKey !== 'feed') paintSlate(wallCanvas, fill('{venue}', S.data) || 'Live', 'Live');
      wallKey = 'feed';
      R.setLive(wallCanvas);
      return;
    }
    // a set can letter its own wall from the data (an arena's scoreboard: '{score}'), falling back to the show
    const d = it?.data || S.data, title = fill(it?.beat.wallText || S.seq.wallText || S.set.wallText || '{show}', d) || fill('{show}', d);
    const rows = src === 'list' ? tableRows({ list: it?.beat.wallList, row: it?.beat.wallRow, limit: 6 }, d) : null, key = `${src}|${title}|${rows?.join()}`;
    if (key === wallKey) return;
    wallKey = key;
    if (rows) paintBoard(wallCanvas, title, rows); else paintSlate(wallCanvas, title, fill(S.seq.wallSub || S.set.wallSub || '', d));
    R.setLive(wallCanvas);
  }

  // `lights` in the data (0..1) dims the set: a house-lights-down moment in a show, sent as a live fact
  const lit = () => { const k = Number(S.data?.lights); return Number.isFinite(k) && S.data.lights !== '' ? Math.max(0.03, Math.min(1, k)) : 1; };
  const light = () => ({ lamps: S.lamps, lampOn: true, lampLevel: lit(), day: (S.set.ambient ?? 0.5) * lit(), sky: [0.7, 0.8, 1], wins: [NO_WIN], ...(S.wall ? { tvOn: { first: S.wall.first, count: S.wall.count } } : {}) });

  function paintSources(now, it) {
    const list = gfx.painted;
    if (!list.length || now - lastFeed < FEED_MS) return;
    lastFeed = now;
    const cams = now - lastPip >= PIP_MS;
    if (cams) lastPip = now;
    for (const p of list) {
      if (p.kind === 'cam' && !cams) continue;
      const c = p.canvas.getContext('2d');
      if (p.kind === 'cam') {
        const shot = { cam: p.source.split(':')[1], frame: 'wide', on: Object.keys(S.seq.roles || {}) };
        R.render(shotCamera(S.set, S.seq, shot, 0.5, 0), light());
        c.drawImage(pic(), 0, 0, p.canvas.width, p.canvas.height);
      } else if (p.kind === 'wall') c.drawImage(wallCanvas, 0, 0, p.canvas.width, p.canvas.height);
      else if (p.kind === 'feed') {
        const f = feed?.();
        if (f && f.width) { try { c.drawImage(f, 0, 0, p.canvas.width, p.canvas.height); continue; } catch { /* the slate below */ } }
        if (!p.slated) paintSlate(p.canvas, fill('{venue}', p.data) || 'Live', 'Live');
      } else paintSlate(p.canvas, p.source.split(':')[1] || p.source);
    }
    void it;
  }

  // The Broadcast Studio's scene editor: `view` is a function giving the camera to draw from in place of
  // the beat's shot (its work camera), and `pip` another it copies into `pipOut` a few times a second.
  let view = null, pip = null, pipOut = null, lastInset = 0;
  function render(now) {
    if (!S || !S.tl.length) return;
    if (hostGl) sizeOf();
    // a graphic whose line is still waiting its turn: whoever's on makes room for it now
    if (S.live?.next && !S.live.next.on && now - S.live.next.at > UP_WAIT) {
      const on = S.tl[S.tl.length - 1];
      raiseUp();
      const U = S.live.up, shot = U && (U.shots[on?.role || S.live.prevRole] || Object.values(U.shots)[0]);
      if (shot) pushLive({ id: `l${++S.live.k}`, shot: { ...shot, ...(U.sting ? { cut: 'sting' } : {}) }, up: U.clear, ...(U.sting ? { stingText: U.sting } : {}), gfx: [] }, { role: on?.role || '', dur: 3 });
    }
    const i = beatAt(S.tl, t), it = S.tl[i];
    if (i !== beatNow) enterBeat(i);
    if (S.staged) { renderStaged(it, now); return; }
    const k = kOf(it, t), shot = shotCamera(S.set, S.seq, it.beat.shot, k, t - it.t0, aspectNow(), clearOf(it));
    const cam = (view && view(S.set)) || shot;
    // ⚠ NOBODY IS BUILT ON THE PAGE. A close-up figure is ~250 ms to build, and a set's whole cast was built the frame
    // the TV came on; each one waits for the worker and steps onto the set when it's ready
    R.setFigures(figurePeople(SET_FRAME, bodiesAt(it, cam.eye), now / 1000, { level: phone ? 'lite' : 'hd', eye: cam.eye, ready: figureAhead }).filter((f) => !f.waiting));
    paintWall(it, now);
    gfx.sync(S.live ? [...placed(gfxAt(S.tl, t)), ...upNow()] : placed(gfxAt(S.tl, t)));
    paintSources(now, it);
    if (pip && pipOut && now - lastInset > PIP_MS) {
      const pc = pip(S.set);
      if (pc) { lastInset = now; R.render(pc, light()); pipOut.getContext('2d').drawImage(pic(), 0, 0, pipOut.width, pipOut.height); }
    }
    R.render(cam, light());
    if (fullOn() && R.out) presentTarget(hostGl, R.out, canvas, { sizeDest: false });
    drawTransition(now);
    onFrame?.();
  }

  // One frame of a staged sequence: the people where its cues have put them, what they've set off, and the light.
  function renderStaged(it, now) {
    const into = t - it.t0 + over, k = kOf(it, t);
    F = S.act ? S.act.frame(it, into) : null;
    const shot = shotCamera(S.set, S.seq, it.beat.shot, k, into, aspectNow(), clearOf(it), F?.live);
    let cam = view && view(S.set);
    if (!cam) { const q = F && S.act.shake(F); cam = q ? { ...shot, shake: [q.x, q.y], roll: (shot.roll || 0) + q.roll } : shot; }
    const lit = F ? S.act.light(F, light(), S.lamps) : light();
    drawPeople(cam, now / 1000, lit);
    paintWall(it, now);
    // (a name strap keeps off the captions)
    const low = foot ? `${(footNow() * 100).toFixed(1)}cqh` : '';
    if (low !== footSet) { footSet = low; if (low) host.style.setProperty('--sq-foot', low); else host.style.removeProperty('--sq-foot'); }
    gfx.sync(placed(gfxAt(S.tl, t)));
    paintSources(now, it);
    if (pip && pipOut && now - lastInset > PIP_MS) { const pc = pip(S.set); if (pc) { lastInset = now; R.render(pc, lit); pipOut.getContext('2d').drawImage(pic(), 0, 0, pipOut.width, pipOut.height); } }
    R.render(cam, view ? lit : { ...lit, ...(cam.focus > 0 ? { focus: cam.focus } : {}) });
    if (fullOn() && R.out) presentTarget(hostGl, R.out, canvas, { sizeDest: false });
    if (F) { if (playing) S.act.hear(F); else S.act.stopBeds(); readyNext(it); }
    drawTransition(now);
    onFrame?.();
  }
  function drawPeople(cam, secs, lit) {
    if (!F) { R.setFigures([]); return; }
    const list = S.act.bodies(F, S.cast, mouthOf, secs, cam.eye), recs = figurePeople(SET_FRAME, list, secs, { level: phone ? 'lite' : 'hd', eye: cam.eye, ready: figureAhead });
    seen.clear();
    list.forEach((b) => seen.set(b.role, { at: b.at, yaw: b.yaw, lift: b.lift, pose: b.pose, base: b.clip || (b.pose === 'sit' ? 'sit' : 'idle'), basePhase: b.phase ?? 0, k: 0, track: F.beat.pose?.[b.role] || null }));
    // (somebody not built yet isn't on the set, and neither is what they're holding; nor is anybody until the figure's
    // shader has linked, which left a gun hanging in the air for fifteen seconds on a busy machine)
    const drawn = R.figuresDrawable !== false, ok = recs.map((f) => !f.waiting && drawn), all = ok.every(Boolean);
    if (all) S.up = true;
    S.act.draw(F, list.filter((_, i) => ok[i]), recs.filter((_, i) => ok[i]), lit);
    R.setFigures(recs.filter((_, i) => ok[i]));
    return all;
  }

  function tick(now) {
    raf = requestAnimationFrame(tick);
    // `fps`: for a picture that's only copied so often (a set on a wall, room-tv.js). Full screen it's the whole window
    if (fps && now - last < 1000 / fps - 5 && !document.fullscreenElement?.contains(host)) return;
    // (a film on the air keeps to the clock however few frames there are, or it falls behind its own sound and jumps)
    const dt = Math.min(S?.staged && mode === 'cued' ? 1 : 0.1, (now - last) / 1000 || 0);
    last = now;
    if (S && playing) {
      // (a film's beat goes on past its length while the broadcast is still on its line)
      if (S.staged && mode === 'cued' && t + dt > cueLimit) over += dt;
      t = Math.min(t + dt, cueLimit);
      if (mode === 'clock' && t >= timelineLength(S.tl)) { playing = false; t = timelineLength(S.tl) - 0.001; onEnd?.(); }
    }
    render(now);
  }
  // a frame from the middle of a staged beat, when most of what it does has happened, then the set put back as it was.
  // False while somebody in it is still being built, so the caller can take it again
  function thumbStaged(it, out, at = it.dur * 0.5) {
    if (!S.act) return false;
    const was = beatNow >= 0 ? S.tl[beatNow]?.i : null, keep = F;
    toSet(it.i);
    F = S.act.frame(it, at);
    const cam = shotCamera(S.set, S.seq, it.beat.shot, Math.min(1, at / it.dur), at, aspectNow(), clearOf(it), F.live), lit = S.act.light(F, light(), S.lamps);
    const all = drawPeople(cam, it.t0 + at, lit); paintWall(it, 0);
    R.render(cam, { ...lit, ...(cam.focus > 0 ? { focus: cam.focus } : {}) });
    out.getContext('2d').drawImage(pic(), 0, 0, out.width, out.height);
    F = keep;
    if (was != null) toSet(was);
    return all;
  }
  // a beat by its line's id, or the first line of beat number `i` (a conversation's or a repeated one's)
  const beatOf = (i) => S.tl.find((x) => x.i === i) || S.tl.find((x) => x.bi === i);
  const start = () => { if (!raf) { last = performance.now(); raf = requestAnimationFrame(tick); } };

  return {
    canvas, renderer: R, gfx,
    // the picture on the context it was handed ({ tex, w, h }, row 0 at the bottom), or null on its own canvas
    texture: () => (hostGl && R.out ? R.out : null),
    get state() { return S; },
    get time() { return t; },
    get length() { return S ? timelineLength(S.tl) : 0; },
    get playing() { return playing; },
    get beat() { return beatNow; },
    get bodies() { return seen; },
    // true once the set's seated people are built (figure-ahead.js), so the TV can hold its picture behind static
    // until nobody's going to pop in; asking queues any that aren't
    liveReady: () => !!S && (S.staged ? !!S.act && !!S.up : true) && (S.staged ? [] : bodiesAt(null)).every(builtAhead),
    load, setData, start, liveStart, liveCast, liveLine, liveAct, liveCamera, liveDirection, liveBlock, liveStaging, liveKnows, liveData, liveCard, liveGraphic, liveDown() { if (S?.live) S.live.up = S.live.next = null; },
    play() { if (S && t >= timelineLength(S.tl) - 0.01) { t = 0; beatNow = -1; } playing = true; if (beatNow >= 0) voiceLine(S.tl[beatNow]); start(); },
    pause() { playing = false; act?.stopBeds(); },
    seek(s) { t = Math.max(0, s); over = 0; },
    seekBeat(i) { const it = S && beatOf(i); if (it) { t = it.t0 + Math.min(0.05, it.dur / 2); over = 0; beatNow = -1; } },
    // A film on the air (plugins/broadcast `staging` with a cue): beat `id` starts now, or started `into` seconds ago.
    cueReel(id, into = 0) {
      const n = S ? S.tl.findIndex((x) => x.beat.id === id) : -1;
      if (n < 0) return false;
      const it = S.tl[n];
      // Nobody speaking, the picture cuts itself from one beat to the next, on the frame, and stops short of the next
      // line or a card (`gate`). So a cue that finds it there already, or near enough, only says it may go on.
      let last = n;
      while (S.tl[last + 1] && !S.tl[last + 1].spoken && !S.tl[last + 1].beat.gate) last++;
      const due = it.t0 + Math.max(0, into), end = S.tl[last].t0 + S.tl[last].dur - 0.02;
      if (!playing || beatNow < 0 || it.spoken || it.beat.gate || t < due - 0.6 || t > end) { t = Math.min(due, it.t0 + Math.max(0, it.dur - 0.05)); over = Math.max(0, into - it.dur); }
      cueLimit = end;
      playing = true; start();
      return true;
    },
    // a staged beat `secs` in, drawn into `out`, for a contact sheet
    still(i, secs, out) { const it = S && beatOf(i); return !!it && !!S.act && thumbStaged(it, out, secs); },
    // true once a staged sequence's people can be drawn
    get staged() { return !!S?.act; },
    get frame() { return F; },
    // Live: spoken beat `i` (an index into the sequence's beats) is airing now, and `trace` is its voice.
    cue(i, trace = null) {
      if (!S) return;
      const n = S.tl.findIndex((x) => x.i === i);
      if (n < 0) return;
      const it = S.tl[n];
      t = it.t0;
      const next = S.tl.slice(n + 1).find((x) => x.spoken);
      cueLimit = next ? next.t0 - 0.02 : timelineLength(S.tl) - 0.02;
      playing = true;
      if (it.text) lips.set(it.role, { track: trace?.length ? mouthTrack(trace) : textTrack(it.text), t0: performance.now() });
      start();
    },
    // Live: the voice has started on somebody's line, so their mouth takes its timing.
    voice(name, trace, delay = 0, effort = 0) {
      const role = S && Object.keys(S.cast).find((r) => S.cast[r].name === name);
      if (role && trace?.length) lips.set(role, { track: mouthTrack(trace), t0: performance.now() + delay * 1000, effort });
    },
    // one frame of beat `i` into a small canvas, for the storyboard
    thumb(i, out) {
      const it = S && beatOf(i);
      if (!it) return false;
      if (S.staged) return thumbStaged(it, out);
      // a dressed sequence: the stage as it is at that beat, then back to how it is at the one on screen
      const dressed = !S.live && S.seq.beats.some((b) => b.dress);
      if (dressed) redress(dressAt(S.seq.beats, it.i));
      const cam = shotCamera(S.set, S.seq, it.beat.shot, 0.5, 0, aspectNow(), clearOf(it));
      R.setFigures(figurePeople(SET_FRAME, bodiesAt(it, cam.eye), 0, { level: 'lite', eye: cam.eye }));
      paintWall(it, 0);
      R.render(cam, light());
      out.getContext('2d').drawImage(pic(), 0, 0, out.width, out.height);
      if (dressed) redress(dressAt(S.seq.beats, beatNow >= 0 ? S.tl[beatNow]?.i ?? 0 : 0));
      return true;
    },
    // the scene editor's own camera (null gives the shot back), and an inset through another
    setView(fn) { view = typeof fn === 'function' ? fn : null; },
    setPip(fn, out) { pip = typeof fn === 'function' ? fn : null; pipOut = out || null; lastInset = 0; },
    // the set changed under the same sequence (a piece dragged): built again, the people where they are
    restage(set, id = '') {
      if (!S || !set) return;
      if (S.staged) {
        S.sets = { ...S.sets, [id || S.on?.id || S.seq.set]: set }; S.built?.clear(); S.on = null; S.asked = -1;
        S.act?.load(S.seq, S.sets, S.tl);
        if (S.act && beatNow >= 0) toSet(S.tl[beatNow]?.i ?? 0);
        return;
      }
      S.set = set; dressKey = null;
      lookGfx(set);
      const at = beatNow >= 0 ? S.tl[beatNow]?.i ?? 0 : 0;
      redress(!S.live && S.seq.beats.some((b) => b.dress) ? dressAt(S.seq.beats, at) : {});
    },
    stop() { cancelAnimationFrame(raf); raf = 0; playing = false; act?.stopBeds(); trans = null; endSting(); veil.style.opacity = '0'; },
    dispose() { cancelAnimationFrame(raf); raf = 0; act?.dispose(); gfx.dispose(); R.dispose?.(); canvas.remove(); veil.remove(); black.remove(); S = null; },
  };
}
export { sourceKind };
