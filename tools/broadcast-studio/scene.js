// THE SCENE EDITOR: the Broadcast Studio's Scene tab. The set in 3-D through a work camera you move
// freely, with everything on it picked and moved in the picture itself: pieces, marks, cameras, lamps,
// the focus point, and the props a beat's `dress` puts on the stage (client/shared/stage-dress.js).
// Beside it an outliner, the piece library and the dressing panel; over it the gizmos and an inset
// through the camera that's picked. It writes the same documents the forms do, through the Studio's
// `editable`, so a skin's change still lands in the skin. See tools/broadcast-studio/README.md.
//
// The picture is the sequence player's own (sequence-player.js `setView`, `setPip`, `restage`), so what
// you dress here is lit, inked and peopled as it airs. The gizmos are a 2-D canvas over it, projected
// with the renderer's own camera sums (gl/room-renderer.js roomView/roomProj).

import { roomKit } from '/client/game/js/panels/gl/room-kit.js';
import { SET_PIECES, SET_FRAME } from '/client/game/js/panels/gl/set-mesh.js';
import { tonightPieces } from '/client/game/js/panels/gl/set-tonight.js';
import { locationPieces } from '/client/game/js/panels/gl/set-location.js';
import { courtPieces } from '/client/game/js/panels/gl/set-court.js';
import { hallPieces } from '/client/game/js/panels/gl/set-hall.js';
import { filmPieces } from '/client/game/js/panels/gl/set-film.js';
import { churchPieces } from '/client/game/js/panels/gl/set-church.js';
import { controlPieces } from '/client/game/js/panels/gl/set-control.js';
import { volumePieces } from '/client/game/js/panels/gl/set-volume.js';
import { ENVIRONMENTS, SPOT_NAMES, spotsOf, dressSet, dressAt } from '/client/shared/stage-dress.js';
import { shotCamera, beatAt } from '/client/shared/sequence.js';
import { createPoseEditor } from '/scene-pose.js';

const STRIDE = 12;                 // ballpark-mesh.js vertex layout: position first
const ASPECT = 16 / 9;
const TIMES = ['', 'dawn', 'day', 'dusk', 'night'];
const WEATHERS = ['', 'clear', 'rain', 'snow', 'fog', 'ash'];
const COL = { sel: '#e8c070', piece: 'rgba(160,180,210,0.55)', prop: '#c792ea', env: 'rgba(120,200,160,0.5)', mark: '#7fd18a', cam: '#39a0ff', lamp: '#ffd66b', focus: '#ff7a6b', grid: 'rgba(140,160,200,0.13)', room: 'rgba(140,160,200,0.45)', spot: 'rgba(199,146,234,0.8)' };

// ── The library's shelves: which file a piece came from says what kind of set it's for ──────────
const stub = { letterOn: () => {}, brandText: () => '', letterWidth: () => 0 };
const SHELVES = (() => {
  const out = [];
  const from = (label, fn) => { try { out.push([label, new Set(Object.keys(fn() || {}))]); } catch { /* a shelf that won't build */ } };
  from('Talk show', () => tonightPieces(stub)); from('Location', locationPieces); from('Court', courtPieces); from('Hall', hallPieces);
  from('Film backlot', filmPieces); from('Church', () => churchPieces(stub)); from('Control room', () => controlPieces(stub)); from('Volume stage', volumePieces);
  return out;
})();
const shelfOf = (k) => SHELVES.find(([, s]) => s.has(k))?.[0] || 'Studio';

// ── Bounds: a piece's box, drawn once at the origin with the real kit and read off its vertices ──
const BOX = new Map();
const plain = (lp, n, c) => c;
function boundsOf(p, set) {
  const { at = [0, 0], pid, env, ...rest } = p;
  void pid; void env;
  const key = `${set.room?.w}|${set.room?.d}|${set.room?.h}|${JSON.stringify(rest)}`;
  let b = BOX.get(key);
  if (!b) {
    b = null;
    const row = SET_PIECES[p.type];
    if (row) {
      try {
        const K = roomKit(SET_FRAME, plain, { textures: {}, cell: 1e4 });
        row.draw(K, { ...p, at: [0, 0] }, set, {});
        const m = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
        for (const batch of [K.solid, K.screen, K.glass, ...K.textured.values()]) {
          const d = batch.data;
          for (let i = 0; i < batch.n; i++) {
            const o = i * STRIDE;
            for (let a = 0; a < 3; a++) { const v = d[o + a]; if (v < m[a]) m[a] = v; if (v > m[a + 3]) m[a + 3] = v; }
          }
        }
        if (Number.isFinite(m[0])) b = m;
      } catch { /* drawn below as a small box */ }
    }
    if (!b) b = [-0.3, 0, -0.3, 0.3, 1, 0.3];
    if (BOX.size > 3000) BOX.clear();
    BOX.set(key, b);
  }
  return [b[0] + at[0], b[1], b[2] + at[1], b[3] + at[0], b[4], b[5] + at[1]];
}

// ── Camera sums: the renderer's view (gl/room-renderer.js roomView), done here so the overlay lines up ──
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
function basis(cam) {
  const y = cam.yaw || 0, p = cam.pitch || 0;
  const f = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
  const r = norm(cross(f, [0, 1, 0])), u = cross(r, f);
  return { f, r, u, e: cam.eye, t: Math.tan(((cam.fov || 70) * Math.PI / 180) / 2) };
}
const snapTo = (n, s) => (s > 0 ? Math.round(n / s) * s : n);
const r2 = (n) => Math.round(n * 1000) / 1000;
const deg = (a) => ((Math.round(a) % 360) + 360) % 360;
const facing = (yaw) => { const a = (yaw || 0) * Math.PI / 180; return [Math.sin(a), Math.cos(a)]; };

export function createSceneEditor(ctx) {
  const { S, h, field, $ } = ctx;
  const E = {
    cam: null, mode: 'work', snap: 0.05, rotSnap: 15,
    grid: true, spots: false, gizmos: true, people: true, plan: true,
    hidden: new Set(), locked: new Set(), sel: [],
    stage: { seq: null, beat: 0 }, trial: { id: 'b1', hold: 9999, shot: { cam: '', frame: 'full' }, dress: [] },
    side: 'outline', filter: '', lib: '', place: 'piece',
    hover: null, cursor: null, clip: null, model: null, setId: null, lastClick: null, ghost: null, hinted: false, posing: false,
  };
  let overlay = null, octx = null, pipCanvas = null, pipLabel = null, menu = null, restageTimer = 0;

  // ── What's on the stage ──
  const keyOf = (p) => `${p.kind}:${p.id}`;
  const same = (a, b) => !!a && !!b && a.kind === b.kind && String(a.id) === String(b.id);
  const isSel = (p) => E.sel.some((s) => same(s, p));
  const stageSeq = () => (E.stage.seq ? S.docs.get(E.stage.seq) : null);
  const dressBeats = () => { const q = stageSeq(); return q ? q.beats : [E.trial]; };
  const dressBeat = () => (stageSeq() ? Math.min(E.stage.beat, stageSeq().beats.length - 1) : 0);
  const dressNow = () => dressAt(dressBeats(), dressBeat());
  const invalidate = () => { E.model = null; };
  function model() {
    if (E.model) return E.model;
    const view = ctx.setNow();
    if (!view) return null;
    const shown = { ...view, pieces: (view.pieces || []).filter((p, i) => !E.hidden.has(`piece:${i}`)) };
    const dressed = dressSet(shown, dressNow(), (k) => SET_PIECES[k]?.make);
    const entries = dressed.pieces.map((p, n) => {
      const ref = p.pid ? { kind: 'prop', id: p.pid } : p.env ? { kind: 'env', id: n } : { kind: 'piece', id: view.pieces.indexOf(p) };
      return { p, ref, box: boundsOf(p, dressed) };
    });
    E.model = { view, shown, dressed, entries };
    return E.model;
  }
  // the set as the player draws it: hidden pieces left out; the player lays the beat's dress on itself
  const stageSet = () => model()?.shown || ctx.setNow();

  // what a pick is called, for the hover label and the menu
  function nameOf(p) {
    const v = view();
    if (!p || !v) return '';
    if (p.kind === 'piece') return SET_PIECES[v.pieces[p.id]?.type]?.label || v.pieces[p.id]?.type || 'Piece';
    if (p.kind === 'prop') { const pp = propPiece(p.id); return `Prop ${p.id}: ${SET_PIECES[pp?.type]?.label || pp?.type || ''}`; }
    if (p.kind === 'env') { const e = model()?.entries.find((x) => same(x.ref, p)); return `Scenery: ${SET_PIECES[e?.p.type]?.label || ''}`; }
    if (p.kind === 'mark') return `Mark: ${v.marks?.[p.id]?.label || p.id}`;
    if (p.kind === 'camera') return `Camera: ${v.cameras?.[p.id]?.label || p.id}`;
    if (p.kind === 'lamp') return `Lamp ${p.id + 1}`;
    return 'Focus point';
  }
  // a piece standing off the floor of the room: it draws, but no camera of the set will see it
  function outside(box, v = view()) {
    const w = (v?.room?.w || 10) / 2, d = v?.room?.d || 8, cu = (box[0] + box[3]) / 2, cv = (box[2] + box[5]) / 2;
    return cu < -w - 0.05 || cu > w + 0.05 || cv < -2.05 || cv > d + 0.05;
  }

  // ── The work camera ──
  function home(view = ctx.setNow()) {
    const w = view?.room?.w || 10, d = view?.room?.d || 8, f = view?.focus || [0, 1.1, d / 2];
    E.cam = { target: [f[0], 1, f[2]], dist: Math.max(w, d) * 1.05 + 2, yaw: 0.35, pitch: -0.42, fov: 50 };
  }
  function workCam() {
    const c = E.cam, f = [Math.sin(c.yaw) * Math.cos(c.pitch), Math.sin(c.pitch), Math.cos(c.yaw) * Math.cos(c.pitch)];
    return { eye: sub(c.target, mul(f, c.dist)), yaw: c.yaw, pitch: c.pitch, fov: c.fov };
  }
  function shotNow(set) {
    const st = ctx.player()?.state;
    if (!st?.tl?.length) return null;
    const t = ctx.player().time, it = st.tl[beatAt(st.tl, t)];
    return shotCamera(set || st.set, st.seq, it.beat.shot, Math.min(1, (t - it.t0) / it.dur), t - it.t0, ASPECT);
  }
  const camShot = (set, id) => shotCamera(set, null, { cam: id, frame: 'full' }, 0.5, 0, ASPECT);
  // the camera this frame is drawn from
  function viewCam(set = model()?.dressed) {
    if (!set) return null;
    if (E.mode === 'shot') return shotNow(set);
    if (E.mode.startsWith('cam:') && set.cameras?.[E.mode.slice(4)]) return camShot(set, E.mode.slice(4));
    return workCam();
  }
  const playerView = (set) => (E.mode === 'shot' ? null : viewCam(set));
  // the inset: through the camera that's picked, while you're looking from somewhere else
  const pipView = (set) => {
    const p = S.pick;
    if (p?.kind === 'camera' && E.mode !== `cam:${p.id}` && set.cameras?.[p.id]) return camShot(set, p.id);
    return null;
  };
  // leave a camera for the work camera where it stood, so the move starts from what you were seeing
  function toWork() {
    if (E.mode === 'work') return;
    const c = viewCam();
    E.mode = 'work';
    if (!c) return;
    const b = basis(c), dist = 4;
    E.cam = { target: add(c.eye, mul(b.f, dist)), dist, yaw: c.yaw, pitch: Math.max(-1.5, Math.min(1.2, c.pitch)), fov: Math.max(35, Math.min(70, c.fov)) };
    bar();
  }

  // the Pose mode (scene-pose.js): the cast keyed by hand at this beat
  const pose = createPoseEditor({ S, h, field, ctx, E, project, ray, basis, stageSeq: () => stageSeq(), beatIndex: () => dressBeat(), viewCam: () => viewCam(), side: () => side() });
  function posing(on) {
    E.posing = on && !!stageSeq();
    if (E.posing) { E.side = 'pose'; select([]); } else { pose.stop(); if (E.side === 'pose') E.side = 'outline'; }
    bar(); side();
  }

  // ── Projection and rays ──
  const size = () => ({ W: overlay.width, H: overlay.height });
  function project(cam, P) {
    const b = basis(cam), d = sub(P, b.e), z = dot(d, b.f);
    if (z < 0.05) return null;
    const { W, H } = size();
    return [W / 2 + (dot(d, b.r) / z) / (b.t * ASPECT) * W / 2, H / 2 - (dot(d, b.u) / z) / b.t * H / 2, z];
  }
  function line(cam, A, B) {
    const b = basis(cam), za = dot(sub(A, b.e), b.f), zb = dot(sub(B, b.e), b.f), n = 0.06;
    if (za < n && zb < n) return null;
    if (za < n) A = add(A, mul(sub(B, A), (n - za) / (zb - za)));
    if (zb < n) B = add(B, mul(sub(A, B), (n - zb) / (za - zb)));
    const a = project(cam, A), c = project(cam, B);
    return a && c ? [a, c] : null;
  }
  function ray(cam, x, y) {
    const b = basis(cam), { W, H } = size(), nx = (x / W) * 2 - 1, ny = 1 - (y / H) * 2;
    return { o: b.e, d: norm(add(b.f, add(mul(b.r, nx * b.t * ASPECT), mul(b.u, ny * b.t)))) };
  }
  const onPlane = (rr, y0) => { if (Math.abs(rr.d[1]) < 1e-6) return null; const t = (y0 - rr.o[1]) / rr.d[1]; return t > 0 ? add(rr.o, mul(rr.d, t)) : null; };
  function hitBox(rr, b) {
    let t0 = 0, t1 = Infinity;
    for (let a = 0; a < 3; a++) {
      const inv = 1 / (rr.d[a] || 1e-9);
      let ta = (b[a] - rr.o[a]) * inv, tb = (b[a + 3] - rr.o[a]) * inv;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) return null;
    }
    return t0;
  }
  // a height on the vertical through `at` nearest the ray: how a lamp or a camera is lifted
  function heightOn(rr, at) {
    // the line Q + s(0,1,0) and the ray o + t d: s where they come closest
    const w0 = sub([at[0], 0, at[1]], rr.o), b = rr.d[1], c = dot(rr.d, rr.d), e = dot(rr.d, w0), den = c - b * b;
    if (Math.abs(den) < 1e-6) return null;
    return (b * e - c * w0[1]) / den;
  }

  // ── Reading and writing what's picked ──
  const raw = () => ctx.rawSet();
  const view = () => model()?.view;
  function lampsRaw() {
    const r = raw(), v = view();
    if (!r.lamps) r.lamps = structuredClone(v?.lamps || []);
    return r.lamps;
  }
  function focusRaw() {
    const r = raw(), v = view();
    if (!r.focus) r.focus = structuredClone(v?.focus || [0, 1.1, (v?.room?.d || 8) / 2]);
    return r.focus;
  }
  const propNow = (pid) => dressNow().props?.[pid] || null;
  const propPiece = (pid) => model()?.entries.find((x) => x.ref.kind === 'prop' && x.ref.id === pid)?.p || null;
  // a prop changed from this beat on: the beat's own change of it if it has one, else a new one
  function propChange(pid, patch) {
    const beats = dressBeats(), b = beats[dressBeat()], cur = propNow(pid);
    if (!b || !cur) return;
    const list = (b.dress ||= []);
    const own = [...list].reverse().find((c) => c.prop?.id === pid);
    if (own) Object.assign(own.prop, patch);
    else list.push({ prop: { id: pid, kind: cur.kind, at: cur.at, ...(cur.keep ? { keep: true } : {}), ...(cur.yaw != null ? { yaw: cur.yaw } : {}), ...patch } });
    dressTouched();
  }
  function dressTouched() { const q = stageSeq(); if (q) ctx.touch(q); invalidate(); restage(true); ctx.dressChanged?.(); }
  function freePid(kind) { const stem = String(kind).replace(/[^a-z]/g, '').slice(0, 5) || 'prop', used = new Set([...Object.keys(dressNow().props || {}), ...dressBeats().flatMap((b) => (b.dress || []).map((c) => c.prop?.id).filter(Boolean))]); let n = 1; while (used.has(`${stem}${n}`)) n++; return `${stem}${n}`; }
  function addProp(kind, at) {
    const b = dressBeats()[dressBeat()];
    if (!b) return null;
    const id = freePid(kind);
    (b.dress ||= []).push({ prop: { id, kind, at: [r2(at[0]), r2(at[1])] } });
    dressTouched();
    return { kind: 'prop', id };
  }
  function strike(pid) {
    const b = dressBeats()[dressBeat()];
    if (!b) return;
    const before = dressAt(dressBeats(), dressBeat() - 1).props?.[pid];
    // a prop this beat put on comes off by taking its line out; one already there is struck
    b.dress = (b.dress || []).filter((c) => !(c.prop?.id === pid && !before));
    if (before) b.dress.push({ strike: pid });
    if (!b.dress.length) delete b.dress;
    dressTouched();
  }
  function setScene(scene, time = '', weather = '') {
    const b = dressBeats()[dressBeat()];
    if (!b) return;
    const list = (b.dress || []).filter((c) => !c.scene);
    if (scene) list.unshift({ scene, time, weather });
    if (list.length) b.dress = list; else delete b.dress;
    dressTouched();
  }

  function posOf(p) {
    const v = view();
    if (!v) return null;
    if (p.kind === 'piece') return v.pieces[p.id]?.at;
    if (p.kind === 'mark') return v.marks?.[p.id]?.at;
    if (p.kind === 'camera') return v.cameras?.[p.id]?.at;
    if (p.kind === 'lamp') { const l = v.lamps?.[p.id]; return l && [l.p[0], l.p[2]]; }
    if (p.kind === 'focus') { const f = v.focus || [0, 1.1, (v.room?.d || 8) / 2]; return [f[0], f[2]]; }
    if (p.kind === 'prop') return propPiece(p.id)?.at;
    return null;
  }
  // the point a gizmo stands at, in the room
  function pointOf(p) {
    const v = view(), at = posOf(p);
    if (!at) return null;
    if (p.kind === 'mark') return [at[0], +v.marks[p.id].lift || 0, at[1]];
    if (p.kind === 'camera') return [at[0], v.cameras[p.id].h ?? 1.5, at[1]];
    if (p.kind === 'lamp') return [at[0], v.lamps[p.id].p[1], at[1]];
    if (p.kind === 'focus') return [at[0], (v.focus || [0, 1.1])[1], at[1]];
    return [at[0], 0, at[1]];
  }
  // can it move? a template's fixed piece and the environment's scenery can't
  function movable(p) {
    if (E.locked.has(keyOf(p))) return false;
    if (p.kind === 'env') return false;
    if (p.kind === 'piece') return !!ctx.editable('piece', p.id);
    if (p.kind === 'mark' || p.kind === 'camera') return !!ctx.editable(p.kind, p.id);
    return true;
  }
  function setPos(p, at) {
    at = [r2(at[0]), r2(at[1])];
    if (p.kind === 'piece' || p.kind === 'mark' || p.kind === 'camera') { const o = ctx.editable(p.kind, p.id); if (o) o.at = at; } else if (p.kind === 'lamp') { const l = lampsRaw()[p.id]; if (l) { l.p = [at[0], l.p[1], at[1]]; } } else if (p.kind === 'focus') { const f = focusRaw(); f[0] = at[0]; f[2] = at[1]; } else if (p.kind === 'prop') {
      // near a named spot, with the spots showing, it's put on the spot by name
      if (E.spots) { const sp = Object.entries(spotsOf(view())).find(([, s]) => Math.hypot(s[0] - at[0], s[1] - at[1]) < 0.25); if (sp) { propChange(p.id, { at: sp[0] }); return; } }
      propChange(p.id, { at });
      return;
    }
    ctx.touch(raw());
  }
  function setHeight(p, y) {
    y = r2(Math.max(0, y));
    if (p.kind === 'camera') { const o = ctx.editable('camera', p.id); if (o) o.h = Math.max(0.2, y); } else if (p.kind === 'lamp') { const l = lampsRaw()[p.id]; if (l) l.p = [l.p[0], Math.max(0.2, y), l.p[2]]; } else if (p.kind === 'focus') focusRaw()[1] = y;
    else if (p.kind === 'mark') { const o = ctx.editable('mark', p.id); if (o) { if (y > 0.01) o.lift = y; else delete o.lift; } } else return;
    ctx.touch(raw());
  }
  const yawOf = (p) => (p.kind === 'piece' ? view().pieces[p.id]?.yaw : p.kind === 'mark' ? view().marks?.[p.id]?.yaw ?? 180 : p.kind === 'prop' ? propPiece(p.id)?.yaw : null);
  function turnable(p) {
    if (!movable(p)) return false;
    if (p.kind === 'mark' || p.kind === 'prop') return true;
    if (p.kind !== 'piece') return false;
    const vp = view().pieces[p.id], row = SET_PIECES[vp?.type];
    return vp?.yaw != null || 'yaw' in (row?.make || {}) || (row?.fields || []).some((f) => f.k === 'yaw');
  }
  function setYaw(p, yaw) {
    yaw = deg(yaw);
    if (p.kind === 'piece' || p.kind === 'mark') { const o = ctx.editable(p.kind, p.id); if (o) o.yaw = yaw; ctx.touch(raw()); } else if (p.kind === 'prop') propChange(p.id, { yaw });
  }

  // ── Adding, removing, copying ──
  const letter = (obj, stem) => { let n = 1; while (obj?.[`${stem}${n}`]) n++; return `${stem}${n}`; };
  function addPiece(type, at) {
    const r = raw(), row = SET_PIECES[type];
    if (!r || !row) return null;
    (r.pieces ||= []).push({ type, ...structuredClone(row.make), at: [r2(at[0]), r2(at[1])] });
    ctx.touch(r); invalidate();
    return { kind: 'piece', id: model().view.pieces.length - 1 };
  }
  function place(type, at) {
    ctx.checkpoint();
    const p = E.place === 'prop' ? addProp(type, at) : addPiece(type, at);
    if (p) select([p]);
    changed();
    ctx.commit();
  }
  function removeOne(p, r = raw()) {
    const v = view(), skin = !!r.base;
    if (p.kind === 'piece') {
      const nBase = v.pieces.length - (r.pieces || []).length, vp = v.pieces[p.id];
      if (!skin || p.id >= nBase) r.pieces.splice(skin ? p.id - nBase : p.id, 1);
      else if (vp?.part) (r.parts ||= {})[vp.part] = null;
      else return false;
    } else if (p.kind === 'mark' || p.kind === 'camera') {
      const coll = p.kind === 'mark' ? 'marks' : 'cameras';
      if (skin) (r[coll] ||= {})[p.id] = null; else delete r[coll]?.[p.id];
    } else if (p.kind === 'lamp') lampsRaw().splice(p.id, 1);
    else if (p.kind === 'prop') { strike(p.id); return true; } else return false;
    return true;
  }
  function removeSel() {
    if (!E.sel.length) return;
    ctx.checkpoint();
    // highest index first, so the ones after aren't renumbered under us
    const list = [...E.sel].sort((a, b) => (typeof b.id === 'number' && typeof a.id === 'number' ? b.id - a.id : 0));
    let n = 0;
    for (const p of list) if (E.locked.has(keyOf(p)) ? false : removeOne(p)) n++;
    E.hidden.clear();
    ctx.touch(raw()); select([]); changed(); ctx.commit();
    ctx.status(n ? `Took out ${n}` : 'Nothing there can be taken out');
  }
  // what's picked, as plain data, so it can be put back anywhere
  function grab(p) {
    const v = view();
    if (p.kind === 'piece') { const c = structuredClone(v.pieces[p.id]); delete c.part; delete c.env; delete c.pid; return { kind: 'piece', data: c }; }
    if (p.kind === 'mark') return { kind: 'mark', id: p.id, data: structuredClone(v.marks[p.id]) };
    if (p.kind === 'camera') return { kind: 'camera', id: p.id, data: structuredClone(v.cameras[p.id]) };
    if (p.kind === 'lamp') return { kind: 'lamp', data: structuredClone(v.lamps[p.id]) };
    if (p.kind === 'prop') { const pp = propPiece(p.id); return pp && { kind: 'prop', data: { kind: pp.type, at: pp.at, yaw: pp.yaw } }; }
    return null;
  }
  // `shift` [du, dv] off where it was; `mirror` flips it across the middle of the set
  function putBack(items, { shift = [0.5, 0.5], mirror = false } = {}) {
    const r = raw(), out = [];
    const where = (at) => (mirror ? [r2(-at[0]), r2(at[1])] : [r2(at[0] + shift[0]), r2(at[1] + shift[1])]);
    const turn = (y) => (mirror && y != null ? deg(-y) : y);
    for (const it of items.filter(Boolean)) {
      const d = structuredClone(it.data);
      if (it.kind === 'piece') { d.at = where(d.at); if (d.yaw != null) d.yaw = turn(d.yaw); (r.pieces ||= []).push(d); invalidate(); out.push({ kind: 'piece', id: model().view.pieces.length - 1 }); } else if (it.kind === 'mark' || it.kind === 'camera') {
        const coll = it.kind === 'mark' ? 'marks' : 'cameras', id = letter(view()[coll], it.kind === 'mark' ? 'm' : 'cam');
        d.at = where(d.at); if (it.kind === 'mark') d.yaw = turn(d.yaw ?? 180);
        d.label = `${d.label || it.id} ${mirror ? '(mirrored)' : 'copy'}`;
        (r[coll] ||= {})[id] = d; out.push({ kind: it.kind, id });
      } else if (it.kind === 'lamp') { const L = lampsRaw(); const at = where([d.p[0], d.p[2]]); L.push({ ...d, p: [at[0], d.p[1], at[1]] }); out.push({ kind: 'lamp', id: L.length - 1 }); } else if (it.kind === 'prop') {
        const at = Array.isArray(d.at) ? d.at : spotsOf(view())[d.at] || [0, 4];
        const p = addProp(d.kind, where(at));
        if (p && d.yaw != null) propChange(p.id, { yaw: turn(d.yaw) });
        if (p) out.push(p);
      }
    }
    ctx.touch(r); invalidate();
    return out;
  }
  function duplicate(mirror = false) {
    if (!E.sel.length) return;
    ctx.checkpoint();
    const made = putBack(E.sel.map(grab), { mirror });
    select(made); changed(); ctx.commit();
    ctx.status(`${mirror ? 'Mirrored' : 'Copied'} ${made.length}`);
  }
  function copy() { E.clip = E.sel.map(grab).filter(Boolean); ctx.status(`${E.clip.length} on the clipboard`); }
  function paste() {
    if (!E.clip?.length) return;
    ctx.checkpoint();
    // at the cursor if it's on the floor, else beside where they were
    const first = E.clip[0], at0 = first.kind === 'lamp' ? [first.data.p[0], first.data.p[2]] : Array.isArray(first.data.at) ? first.data.at : null;
    const shift = E.cursor && at0 ? [E.cursor[0] - at0[0], E.cursor[1] - at0[1]] : [0.5, 0.5];
    const made = putBack(E.clip, { shift });
    select(made); changed(); ctx.commit();
  }
  function nudge(du, dv) {
    const list = E.sel.filter(movable);
    if (!list.length) return;
    ctx.checkpoint();
    for (const p of list) { const at = posOf(p); if (at) setPos(p, [at[0] + du, at[1] + dv]); }
    changed(); ctx.commitSoon();
  }
  function rotate(d) {
    const list = E.sel.filter(turnable);
    if (!list.length) return;
    ctx.checkpoint();
    for (const p of list) setYaw(p, (yawOf(p) ?? 0) + d);
    changed(); ctx.commitSoon();
  }

  // ── Selection ──
  function select(list, { add: more = false } = {}) {
    if (more) { for (const p of list) { const i = E.sel.findIndex((s) => same(s, p)); if (i >= 0) E.sel.splice(i, 1); else E.sel.push(p); } } else E.sel = [...list];
    S.pick = E.sel[E.sel.length - 1] || null;
    if (S.pick && ['piece', 'mark', 'camera'].includes(S.pick.kind)) S.pick = { kind: S.pick.kind, id: S.pick.id };
    ctx.renderInspector(); ctx.drawPlan(); side();
  }
  // the plan picked something: it's the selection
  function fromPlan() { E.sel = S.pick ? [S.pick] : []; side(); }
  function frameOn(list = E.sel) {
    const pts = [];
    const m = model();
    for (const p of list) {
      const e = m?.entries.find((x) => same(x.ref, p));
      if (e) { pts.push([e.box[0], e.box[1], e.box[2]], [e.box[3], e.box[4], e.box[5]]); continue; }
      const q = pointOf(p);
      if (q) pts.push(q);
    }
    if (!pts.length) { home(); toWork(); E.mode = 'work'; bar(); return; }
    const lo = [0, 1, 2].map((a) => Math.min(...pts.map((q) => q[a]))), hi = [0, 1, 2].map((a) => Math.max(...pts.map((q) => q[a])));
    if (E.mode !== 'work') toWork();
    E.cam.target = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
    E.cam.dist = Math.max(1.6, Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) * 1.4 + 1);
  }

  // ── Changes reach the picture ──
  // a drag rebuilds the set at most every 60ms; anything else at once, and the forms follow
  function restage(soon = false) {
    invalidate();
    const go = () => { restageTimer = 0; ctx.player()?.restage(stageSet()); };
    if (!soon) { clearTimeout(restageTimer); go(); return; }
    if (!restageTimer) restageTimer = setTimeout(go, 60);
  }
  function changed({ forms = true } = {}) {
    restage(true);
    ctx.drawPlan();
    if (forms) { ctx.renderInspector(); side(); }
  }

  // ── Hit testing: handles, then gizmos, then the boxes the ray goes into ──
  const GIZ_PX = 13;
  function handles(cam) {
    const p = S.pick;
    if (!p || E.sel.length !== 1 || !movable(p)) return [];
    const at = posOf(p), q = pointOf(p), out = [];
    if (!at || !q) return out;
    if (turnable(p)) {
      const e = model().entries.find((x) => same(x.ref, p)), rad = e ? Math.max(0.55, Math.hypot(e.box[3] - e.box[0], e.box[5] - e.box[2]) / 2 + 0.15) : 0.55;
      const f = facing(yawOf(p) ?? (p.kind === 'mark' ? 180 : 0)), base = p.kind === 'mark' ? q[1] : 0.02;
      const knob = [at[0] + f[0] * rad, base, at[1] + f[1] * rad], s = project(cam, knob);
      out.push({ kind: 'turn', rad, base, at, s });
    }
    if (['camera', 'lamp', 'focus', 'mark'].includes(p.kind)) {
      const top = [q[0], q[1] + 0.45, q[2]], s = project(cam, top);
      out.push({ kind: 'lift', s, q });
    }
    return out;
  }
  function gizmos() {
    const v = view(), out = [];
    if (!v) return out;
    for (const id of Object.keys(v.marks || {})) out.push({ kind: 'mark', id });
    for (const id of Object.keys(v.cameras || {})) out.push({ kind: 'camera', id });
    (v.lamps || []).forEach((l, i) => out.push({ kind: 'lamp', id: i }));
    out.push({ kind: 'focus', id: 0 });
    return out;
  }
  function hits(x, y) {
    const cam = viewCam(), m = model();
    if (!cam || !m) return [];
    const near = [];
    if (E.gizmos) {
      for (const g of gizmos()) {
        if (E.hidden.has(keyOf(g))) continue;
        const s = project(cam, pointOf(g));
        if (s && Math.hypot(s[0] - x, s[1] - y) < GIZ_PX) near.push({ ref: g, d: s[2] - 100 });
      }
    }
    const rr = ray(cam, x, y);
    for (const e of m.entries) {
      if (e.ref.kind === 'piece' && E.locked.has(keyOf(e.ref)) && !isSel(e.ref)) continue;
      const t = hitBox(rr, e.box);
      // a backdrop or a room-sized piece is hit last, so what stands in front of it can be picked
      if (t != null) near.push({ ref: e.ref, d: t + (e.ref.kind === 'env' ? 50 : 0) + Math.min(6, (e.box[3] - e.box[0]) * (e.box[5] - e.box[2]) * 0.02) });
    }
    return near.sort((a, b) => a.d - b.d).map((n) => n.ref);
  }

  // ── Pointer ──
  let drag = null;
  const pt = (e) => { const r = overlay.getBoundingClientRect(); return [(e.clientX - r.left) * overlay.width / r.width, (e.clientY - r.top) * overlay.height / r.height]; };
  function down(e) {
    if (S.tab !== 'set') return;
    closeMenu();
    E.hinted = true;
    overlay.focus({ preventScroll: true });
    const [x, y] = pt(e), cam = viewCam();
    if (!cam) return;
    overlay.setPointerCapture(e.pointerId);
    if (E.posing && e.button === 0 && !e.altKey && pose.down(e, x, y)) return;
    const panning = e.button === 1 || e.button === 2 || (e.button === 0 && e.altKey && e.shiftKey);
    if (panning || (e.button === 0 && e.altKey)) { drag = { kind: panning ? 'pan' : 'orbit', x, y, moved: false, menu: e.button === 2, cx: e.clientX, cy: e.clientY }; return; }
    if (e.button !== 0) return;
    // a handle on what's picked first
    for (const hd of handles(cam)) {
      if (hd.s && Math.hypot(hd.s[0] - x, hd.s[1] - y) < 11) { ctx.checkpoint(); drag = { kind: hd.kind, hd, p: S.pick, x, y, moved: false }; return; }
    }
    const list = hits(x, y);
    // clicking again on the same spot goes down through what's under it
    const lc = E.lastClick, again = lc && Math.hypot(lc.x - x, lc.y - y) < 4 && lc.n === list.length;
    const idx = again ? (lc.i + 1) % Math.max(1, list.length) : 0;
    const hit = list[idx] || null;
    E.lastClick = { x, y, i: idx, n: list.length };
    if (!hit) { drag = { kind: 'orbit', x, y, moved: false, clear: !e.shiftKey }; return; }
    if (e.shiftKey || e.ctrlKey || e.metaKey) { select([hit], { add: true }); return; }
    if (!isSel(hit)) select([hit]);
    else { S.pick = hit; ctx.renderInspector(); side(); }
    const group = E.sel.filter(movable);
    if (!group.length) return;
    const p0 = pointOf(hit) || [0, 0, 0], y0 = hit.kind === 'piece' || hit.kind === 'prop' ? 0 : p0[1];
    const h0 = onPlane(ray(cam, x, y), y0);
    if (!h0) return;
    ctx.checkpoint();
    drag = { kind: 'move', x, y, y0, h0, lead: hit, start: group.map((p) => ({ p, at: [...(posOf(p) || [0, 0])] })), moved: false };
  }
  function move(e) {
    if (S.tab !== 'set' || !overlay) return;
    const [x, y] = pt(e), cam = viewCam();
    if (!cam) return;
    const fp = onPlane(ray(cam, x, y), 0);
    E.cursor = fp ? [fp[0], fp[2]] : null;
    if (pose.move(e, x, y)) return;
    if (!drag) {
      const hd = handles(cam).find((q) => q.s && Math.hypot(q.s[0] - x, q.s[1] - y) < 11);
      const over = hd ? null : hits(x, y)[0] || null;
      if (!same(over, E.hover)) E.hover = over;
      E.hoverAt = [x, y];
      overlay.style.cursor = hd ? (hd.kind === 'lift' ? 'ns-resize' : 'grab') : over ? (movable(over) ? 'move' : 'pointer') : 'default';
      return;
    }
    const dx = x - drag.x, dy = y - drag.y;
    if (Math.hypot(dx, dy) > 2) drag.moved = true;
    if (drag.kind === 'orbit' || drag.kind === 'pan') {
      if (!drag.moved) return;
      toWork();
      if (drag.kind === 'orbit') { E.cam.yaw -= dx * 0.006; E.cam.pitch = Math.max(-1.52, Math.min(1.2, E.cam.pitch - dy * 0.005)); } else {
        const b = basis(workCam()), k = E.cam.dist * b.t * 2 / overlay.height;
        E.cam.target = add(E.cam.target, add(mul(b.r, -dx * k), mul(b.u, dy * k)));
      }
      drag.x = x; drag.y = y;
      return;
    }
    if (drag.kind === 'move') {
      const hp = onPlane(ray(cam, x, y), drag.y0);
      if (!hp || !drag.moved) return;
      const free = e.altKey, s = free ? 0 : E.snap, lead = drag.start.find((q) => same(q.p, drag.lead)) || drag.start[0];
      // the one you're holding lands on the grid, and the rest keep their places round it
      const to = [snapTo(lead.at[0] + hp[0] - drag.h0[0], s), snapTo(lead.at[1] + hp[2] - drag.h0[2], s)];
      const du = to[0] - lead.at[0], dv = to[1] - lead.at[1];
      for (const q of drag.start) setPos(q.p, [q.at[0] + du, q.at[1] + dv]);
      changed({ forms: false });
      return;
    }
    if (drag.kind === 'turn') {
      const hp = onPlane(ray(cam, x, y), drag.hd.base);
      if (!hp) return;
      let a = Math.atan2(hp[0] - drag.hd.at[0], hp[2] - drag.hd.at[1]) * 180 / Math.PI;
      if (!e.altKey) a = snapTo(a, E.rotSnap);
      setYaw(drag.p, a);
      changed({ forms: false });
      return;
    }
    if (drag.kind === 'lift') {
      const yy = heightOn(ray(cam, x, y), [drag.hd.q[0], drag.hd.q[2]]);
      if (yy == null) return;
      setHeight(drag.p, e.altKey ? yy - 0.45 : snapTo(yy - 0.45, 0.05));
      changed({ forms: false });
    }
  }
  function up() {
    if (pose.up()) return;
    if (!drag) return;
    const d = drag;
    drag = null;
    if (d.kind === 'orbit' && !d.moved && d.clear) select([]);
    if (d.menu && !d.moved) openMenu(d.x, d.y, d.cx, d.cy);
    if (['move', 'turn', 'lift'].includes(d.kind)) { if (d.moved || d.kind !== 'move') { changed(); restage(); } ctx.commit(); }
  }
  function wheel(e) {
    if (S.tab !== 'set') return;
    e.preventDefault();
    toWork();
    const k = Math.exp(Math.sign(e.deltaY) * Math.min(0.3, Math.abs(e.deltaY) * 0.0012));
    // towards the floor point under the cursor, so you zoom into what you're pointing at
    if (k < 1 && E.cursor) { const pull = (1 - k) * 0.5; E.cam.target = [E.cam.target[0] + (E.cursor[0] - E.cam.target[0]) * pull, E.cam.target[1], E.cam.target[2] + (E.cursor[1] - E.cam.target[2]) * pull]; }
    E.cam.dist = Math.max(0.4, Math.min(80, E.cam.dist * k));
  }

  // ── The right-click menu: what can be done to what's under the cursor, or to the floor there ──
  function closeMenu() { menu?.remove(); menu = null; }
  function openMenu(x, y, cx, cy) {
    closeMenu();
    const hit = hits(x, y)[0] || null, cam = viewCam(), fp = cam && onPlane(ray(cam, x, y), 0);
    if (hit && !isSel(hit)) select([hit]);
    const items = [];
    const it = (text, fn, on = true) => { if (on) items.push(h('button', { onclick: () => { closeMenu(); fn(); } }, text)); };
    const sep = () => items.push(h('hr', {}));
    if (E.sel.length) {
      items.push(h('div', { class: 'mhead' }, E.sel.length > 1 ? `${E.sel.length} picked` : nameOf(E.sel[0])));
      const p = E.sel[0], mv = E.sel.some(movable);
      it('Frame it  (F)', () => frameOn());
      it('Look through it', () => { E.mode = `cam:${p.id}`; bar(); }, E.sel.length === 1 && p.kind === 'camera');
      it('Turn 15° left  (Q)', () => rotate(15), E.sel.some(turnable));
      it('Turn 15° right  (E)', () => rotate(-15), E.sel.some(turnable));
      it('Turn round', () => rotate(180), E.sel.some(turnable));
      sep();
      it('Copy beside  (Ctrl+D)', () => duplicate(), mv);
      it('Mirrored copy  (M)', () => duplicate(true), mv);
      it('Copy  (Ctrl+C)', copy);
      it('Hide  (H)', () => { for (const q of E.sel) E.hidden.add(keyOf(q)); select([]); changed(); });
      it(E.sel.every((q) => E.locked.has(keyOf(q))) ? 'Unlock  (L)' : 'Lock  (L)', () => { const all = E.sel.every((q) => E.locked.has(keyOf(q))); for (const q of E.sel) { if (all) E.locked.delete(keyOf(q)); else E.locked.add(keyOf(q)); } side(); });
      sep();
      it('Take out  (Delete)', removeSel, mv);
    } else {
      items.push(h('div', { class: 'mhead' }, fp ? `The floor at ${fp[0].toFixed(2)}, ${fp[2].toFixed(2)}` : 'The view'));
      it('Paste here  (Ctrl+V)', paste, !!E.clip?.length);
      it('A mark here', () => { if (!fp) return; ctx.checkpoint(); const r = raw(), id = letter(view().marks, 'm'); (r.marks ||= {})[id] = { at: [r2(fp[0]), r2(fp[2])], yaw: 180, pose: 'stand', label: id }; ctx.touch(r); select([{ kind: 'mark', id }]); changed(); ctx.commit(); }, !!fp);
      it('A camera here, looking at the set', () => { if (!fp) return; ctx.checkpoint(); const r = raw(), id = letter(view().cameras, 'cam'); (r.cameras ||= {})[id] = { at: [r2(fp[0]), r2(fp[2])], h: 1.5, label: id }; ctx.touch(r); select([{ kind: 'camera', id }]); changed(); ctx.commit(); }, !!fp);
      it('A lamp over here', () => { if (!fp) return; ctx.checkpoint(); const L = lampsRaw(); L.push({ p: [r2(fp[0]), r2((view().room?.h || 4) - 0.5), r2(fp[2])], k: 1 }); ctx.touch(raw()); select([{ kind: 'lamp', id: L.length - 1 }]); changed(); ctx.commit(); }, !!fp && (view()?.lamps?.length || 0) < 6);
      it('A piece here…', () => { E.side = 'library'; E.pendingAt = fp ? [fp[0], fp[2]] : null; side(); ctx.status('Pick a piece in the Library: it goes where you right-clicked'); }, !!fp);
      sep();
      it('Show everything  (Alt+H)', () => { E.hidden.clear(); changed(); }, E.hidden.size > 0);
      it('Frame the whole set', () => { home(); E.mode = 'work'; bar(); });
    }
    menu = h('div', { class: 'scene-menu' }, ...items);
    document.body.append(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(cx, innerWidth - r.width - 6)}px`;
    menu.style.top = `${Math.min(cy, innerHeight - r.height - 6)}px`;
  }

  // ── Drawing the overlay, once a frame, after the picture ──
  function frame() {
    if (S.tab !== 'set' || !overlay) return;
    const mon = $('monitor'), dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.max(1, Math.round(mon.clientWidth * dpr)), H = Math.max(1, Math.round(mon.clientHeight * dpr));
    if (overlay.width !== W || overlay.height !== H) { overlay.width = W; overlay.height = H; }
    const g = octx, cam = viewCam(), m = model();
    g.clearRect(0, 0, W, H);
    if (!cam || !m) return;
    const v = m.view, room = v.room || {}, w = room.w || 10, d = room.d || 8, rh = room.h || 4;
    const seg = (A, B, col, lw = 1, dash = null) => { const l = line(cam, A, B); if (!l) return; g.strokeStyle = col; g.lineWidth = lw * dpr; g.setLineDash(dash ? dash.map((x) => x * dpr) : []); g.beginPath(); g.moveTo(l[0][0], l[0][1]); g.lineTo(l[1][0], l[1][1]); g.stroke(); };
    const label = (P, text, col, dy = -8) => { const s = project(cam, P); if (!s) return; g.font = `${11 * dpr}px system-ui`; g.textAlign = 'center'; g.fillStyle = 'rgba(8,10,16,0.75)'; const tw = g.measureText(text).width; g.fillRect(s[0] - tw / 2 - 3 * dpr, s[1] + dy * dpr - 10 * dpr, tw + 6 * dpr, 13 * dpr); g.fillStyle = col; g.fillText(text, s[0], s[1] + dy * dpr); };
    const dot2 = (P, r, col, fill = true) => { const s = project(cam, P); if (!s) return null; g.beginPath(); g.arc(s[0], s[1], r * dpr, 0, Math.PI * 2); g.setLineDash([]); if (fill) { g.fillStyle = col; g.fill(); } else { g.strokeStyle = col; g.lineWidth = 1.5 * dpr; g.stroke(); } return s; };
    const ring = (c, rad, y, col, lw = 1.5, n = 40) => { let prev = null; for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, P = [c[0] + Math.sin(a) * rad, y, c[1] + Math.cos(a) * rad]; if (prev) seg(prev, P, col, lw); prev = P; } };
    const wire = (b, col, lw, dash) => {
      const c = (i) => [i & 1 ? b[3] : b[0], i & 2 ? b[4] : b[1], i & 4 ? b[5] : b[2]];
      for (const [a, bb] of [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]]) seg(c(a), c(bb), col, lw, dash);
    };

    if (E.grid) {
      const step = 0.5;
      for (let u = -Math.floor(w / 2 / step) * step; u <= w / 2 + 1e-6; u += step) seg([u, 0.002, -2], [u, 0.002, d], Math.abs(u) < 1e-6 ? 'rgba(232,192,112,0.25)' : COL.grid);
      for (let vv = -2; vv <= d + 1e-6; vv += step) seg([-w / 2, 0.002, vv], [w / 2, 0.002, vv], COL.grid);
    }
    // the room: floor and ceiling edges, and the corners
    for (const yy of [0, rh]) { seg([-w / 2, yy, -2], [w / 2, yy, -2], COL.room); seg([w / 2, yy, -2], [w / 2, yy, d], COL.room); seg([w / 2, yy, d], [-w / 2, yy, d], COL.room); seg([-w / 2, yy, d], [-w / 2, yy, -2], COL.room); }
    for (const [u, vv] of [[-w / 2, -2], [w / 2, -2], [w / 2, d], [-w / 2, d]]) seg([u, 0, vv], [u, rh, vv], COL.room);

    for (const e of m.entries) {
      const sel = isSel(e.ref), hov = same(e.ref, E.hover);
      if (e.ref.kind === 'prop') { wire(e.box, sel ? COL.sel : COL.prop, sel ? 2 : 1.2, sel ? null : [4, 3]); label([(e.box[0] + e.box[3]) / 2, e.box[4] + 0.08, (e.box[2] + e.box[5]) / 2], e.ref.id, sel ? COL.sel : COL.prop); continue; }
      if (e.ref.kind === 'piece' && outside(e.box, v)) { wire(e.box, COL.focus, sel ? 2 : 1, [5, 3]); if (!sel) label([(e.box[0] + e.box[3]) / 2, e.box[4] + 0.08, (e.box[2] + e.box[5]) / 2], 'outside the room', COL.focus); }
      if (sel) { wire(e.box, E.locked.has(keyOf(e.ref)) ? COL.focus : COL.sel, 2); label([(e.box[0] + e.box[3]) / 2, e.box[4] + 0.08, (e.box[2] + e.box[5]) / 2], SET_PIECES[e.p.type]?.label || e.p.type, COL.sel); } else if (hov) wire(e.box, e.ref.kind === 'env' ? COL.env : COL.piece, 1);
    }
    // which way round it is: the cameras stand at the front
    label([0, 0.01, -1.6], 'FRONT (the cameras\' side)', 'rgba(141,148,165,0.8)', 4);
    label([0, 0.01, d - 0.3], 'BACK', 'rgba(141,148,165,0.8)', 4);
    // a piece being dragged in from the Library, where it would land
    if (E.ghost) {
      const row0 = SET_PIECES[E.ghost.type];
      if (row0) { const gb = boundsOf({ type: E.ghost.type, ...row0.make, at: E.ghost.at }, m.dressed); wire(gb, COL.sel, 1.5, [4, 3]); label([(gb[0] + gb[3]) / 2, gb[4] + 0.1, (gb[2] + gb[5]) / 2], `${row0.label} (${E.place === 'prop' ? 'prop' : 'set piece'})`, COL.sel); }
    }
    if (E.spots || S.pick?.kind === 'prop') for (const [k, s] of Object.entries(spotsOf(v))) { dot2([s[0], 0.01, s[1]], 3, COL.spot); label([s[0], 0.01, s[1]], k, COL.spot, 14); }

    if (E.gizmos) {
      for (const [id, mk] of Object.entries(v.marks || {})) {
        if (E.hidden.has(`mark:${id}`)) continue;
        const sel = isSel({ kind: 'mark', id }), col = sel ? COL.sel : COL.mark, y = +mk.lift || 0, f = facing(mk.yaw ?? 180);
        ring(mk.at, 0.28, y + 0.01, col, sel ? 2 : 1.3, 24);
        seg([mk.at[0], y + 0.01, mk.at[1]], [mk.at[0] + f[0] * 0.5, y + 0.01, mk.at[1] + f[1] * 0.5], col, 2);
        dot2([mk.at[0], y, mk.at[1]], 4, col);
        label([mk.at[0], y + ((mk.pose || 'sit') === 'sit' ? 1.35 : 1.85), mk.at[1]], mk.label || id, col);
      }
      for (const [id, c] of Object.entries(v.cameras || {})) {
        if (E.hidden.has(`camera:${id}`) || E.mode === `cam:${id}`) continue;
        const sel = isSel({ kind: 'camera', id }), col = sel ? COL.sel : COL.cam, sc = camShot(m.dressed, id), b = basis(sc), L = 0.7;
        const tw = b.t * ASPECT * L, th = b.t * L, mid = add(b.e, mul(b.f, L));
        const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, bb]) => add(mid, add(mul(b.r, a * tw), mul(b.u, bb * th))));
        corners.forEach((q, i) => { seg(b.e, q, col, 1.2); seg(q, corners[(i + 1) % 4], col, 1.2); });
        dot2(b.e, 5, col);
        label(add(b.e, [0, 0.25, 0]), c.label || id, col);
      }
      (v.lamps || []).forEach((l, i) => {
        if (E.hidden.has(`lamp:${i}`)) return;
        const sel = isSel({ kind: 'lamp', id: i }), col = sel ? COL.sel : COL.lamp, P = [l.p[0], l.p[1], l.p[2]];
        seg(P, [l.p[0], 0, l.p[2]], col, 1, [3, 4]);
        const s = dot2(P, 6, col, false);
        if (s) { g.fillStyle = col; g.globalAlpha = Math.min(1, 0.25 + (l.k ?? 1) * 0.35); g.beginPath(); g.arc(s[0], s[1], 3.5 * dpr, 0, 7); g.fill(); g.globalAlpha = 1; }
        if (sel) label(P, `Lamp ${i + 1}`, col, -12);
      });
      const fo = v.focus || [0, 1.1, d / 2], fsel = isSel({ kind: 'focus', id: 0 }), fs = project(cam, fo);
      if (fs) { g.strokeStyle = fsel ? COL.sel : COL.focus; g.lineWidth = 1.5 * dpr; g.setLineDash([]); g.beginPath(); g.moveTo(fs[0] - 8 * dpr, fs[1]); g.lineTo(fs[0] + 8 * dpr, fs[1]); g.moveTo(fs[0], fs[1] - 8 * dpr); g.lineTo(fs[0], fs[1] + 8 * dpr); g.stroke(); g.beginPath(); g.arc(fs[0], fs[1], 5 * dpr, 0, 7); g.stroke(); }
    }
    if (E.posing) pose.draw(g, cam, dpr, seg);
    // the picked one's handles: the ring turns it, the knob lifts it
    for (const hd of handles(cam)) {
      if (hd.kind === 'turn') {
        ring(hd.at, hd.rad, hd.base, 'rgba(232,192,112,0.7)', 1.5);
        if (hd.s) { g.fillStyle = COL.sel; g.beginPath(); g.arc(hd.s[0], hd.s[1], 6 * dpr, 0, 7); g.fill(); }
      } else if (hd.s) {
        seg(hd.q, [hd.q[0], hd.q[1] + 0.45, hd.q[2]], COL.sel, 1.5);
        g.fillStyle = COL.sel; g.beginPath(); g.moveTo(hd.s[0], hd.s[1] - 7 * dpr); g.lineTo(hd.s[0] + 6 * dpr, hd.s[1] + 4 * dpr); g.lineTo(hd.s[0] - 6 * dpr, hd.s[1] + 4 * dpr); g.fill();
      }
    }
    // where you are
    g.font = `${11 * dpr}px system-ui`; g.textAlign = 'left'; g.fillStyle = 'rgba(223,227,234,0.8)';
    const what = E.mode === 'shot' ? 'The beat\'s own shot' : E.mode.startsWith('cam:') ? `Through ${v.cameras?.[E.mode.slice(4)]?.label || E.mode.slice(4)}` : 'Work camera';
    g.fillText(what, 8 * dpr, 16 * dpr);
    if (E.cursor) { g.fillStyle = 'rgba(141,148,165,0.9)'; g.fillText(`across ${E.cursor[0].toFixed(2)}  back ${E.cursor[1].toFixed(2)}`, 8 * dpr, H - 8 * dpr); }
    // what's under the cursor, named beside it
    if (E.hover && !drag && E.hoverAt && !isSel(E.hover)) {
      const t = nameOf(E.hover) + (movable(E.hover) ? '' : E.hover.kind === 'env' ? ' (the environment\'s)' : E.locked.has(keyOf(E.hover)) ? ' (locked)' : ' (fixed)');
      g.font = `${11 * dpr}px system-ui`; g.textAlign = 'left';
      const tw = g.measureText(t).width, x0 = E.hoverAt[0] + 14 * dpr, y0 = E.hoverAt[1] + 18 * dpr;
      g.fillStyle = 'rgba(8,10,16,0.85)'; g.fillRect(x0 - 4 * dpr, y0 - 12 * dpr, tw + 8 * dpr, 16 * dpr);
      g.fillStyle = '#dfe3ea'; g.fillText(t, x0, y0);
    }
    if (!E.hinted && !E.sel.length && !E.posing) {
      g.font = `${12 * dpr}px system-ui`; g.textAlign = 'center'; g.fillStyle = 'rgba(223,227,234,0.75)';
      g.fillText('Click to pick · drag a pick to move it · drag on nothing to orbit · right-click for more · ? for keys', W / 2, H - 26 * dpr);
    }
    const pv = pipView(m.dressed);
    if (pipCanvas) { pipCanvas.hidden = !pv; pipLabel.hidden = !pv; if (pv && S.pick?.kind === 'camera') pipLabel.textContent = `Through ${v.cameras?.[S.pick.id]?.label || S.pick.id}`; }
  }

  // ── The toolbar over the picture ──
  function bar() {
    const el = $('scene-bar');
    if (!el) return;
    const v = view(), cams = Object.entries(v?.cameras || {});
    const btn = (text, title, on, fn) => h('button', { class: on ? 'on' : '', title, onclick: fn }, text);
    const tog = (k, text, title) => btn(text, title, E[k], () => { E[k] = !E[k]; if (k === 'people' || k === 'plan') { if (k === 'plan') $('plan-wrap').hidden = !E.plan; ctx.refresh({ now: true }); } bar(); });
    const look = h('select', { title: 'Look through one of the set\'s cameras', onchange: (e) => { if (e.target.value) { E.mode = e.target.value; bar(); } } });
    look.add(new Option('Through a camera…', '', false, !E.mode.startsWith('cam:')));
    for (const [k, c] of cams) look.add(new Option(c.label || k, `cam:${k}`, false, E.mode === `cam:${k}`));
    const snap = h('select', { title: 'What a drag snaps to (hold Alt for none)', onchange: (e) => { E.snap = +e.target.value; } });
    for (const [k, l] of [[0, 'No snap'], [0.05, 'Snap 5 cm'], [0.25, 'Snap 25 cm'], [0.5, 'Snap 50 cm'], [1, 'Snap 1 m']]) snap.add(new Option(l, k, false, E.snap === k));
    // what the stage is dressed as: the set alone with a trial dressing, or a sequence at one of its beats
    const seqs = ctx.docsOf('sequence').filter((q) => q.set === raw()?.id);
    const stage = h('select', { title: 'Dress the stage as a sequence has it at one of its beats', onchange: (e) => { E.stage = { seq: e.target.value || null, beat: 0 }; if (!E.stage.seq && E.mode === 'shot') E.mode = 'work'; if (!E.stage.seq) posing(false); select([]); ctx.refresh({ now: true }); bar(); side(); } });
    stage.add(new Option('The set alone', '', false, !E.stage.seq));
    for (const q of seqs) stage.add(new Option(q.name, q.id, false, E.stage.seq === q.id));
    const q = stageSeq(), n = q?.beats.length || 0;
    const beatPick = q ? h('span', { class: 'beatpick' },
      h('button', { title: 'The beat before', onclick: () => goBeat(E.stage.beat - 1) }, '◀'),
      h('span', {}, `beat ${E.stage.beat + 1}/${n}`),
      h('button', { title: 'The beat after', onclick: () => goBeat(E.stage.beat + 1) }, '▶')) : null;
    el.replaceChildren(
      btn('Work', 'Your own camera: drag to orbit, right-drag to pan, wheel to zoom', E.mode === 'work', () => { E.mode = 'work'; bar(); }),
      btn('Top', 'Straight down on the set', false, () => { toWork(); E.cam.pitch = -1.52; E.cam.yaw = 0; E.cam.dist = Math.max(v?.room?.w || 10, v?.room?.d || 8) * 1.25; bar(); }),
      btn('Front', 'Level, from the front', false, () => { toWork(); E.cam.pitch = -0.05; E.cam.yaw = 0; E.cam.target = [E.cam.target[0], 1.3, E.cam.target[2]]; bar(); }),
      btn('Home', 'Back to where the view starts', false, () => { home(); E.mode = 'work'; bar(); }),
      look,
      q ? btn('Shot', 'The beat\'s own shot, as it airs', E.mode === 'shot', () => { E.mode = 'shot'; bar(); }) : null,
      q ? btn('Pose', 'Pose the cast by hand at this beat, on a timeline of keys', E.posing, () => posing(!E.posing)) : null,
      h('span', { class: 'sep' }), snap,
      tog('grid', 'Grid', 'The floor grid'), tog('spots', 'Spots', 'The nine named spots a prop can stand on'), tog('gizmos', 'Gizmos', 'Marks, cameras, lamps and the focus point'), tog('people', 'People', 'Somebody on each mark'), tog('plan', 'Plan', 'The plan under the picture'),
      h('span', { class: 'sep' }), h('span', { class: 'hint' }, 'Stage:'), stage, beatPick,
      h('span', { class: 'grow' }),
      btn('?', 'Keys and mouse', false, help));
  }
  function goBeat(i) {
    const q = stageSeq();
    if (!q) return;
    E.stage.beat = Math.max(0, Math.min(q.beats.length - 1, i));
    pose.stop();
    S.pick = null; E.sel = [];
    invalidate();
    ctx.refresh({ now: true }); bar(); side(); ctx.renderInspector();
  }
  function help() {
    alert([
      'Mouse',
      '  Click: pick. Shift or Ctrl-click: add to or take from the picks.',
      '  Click again in the same place: the next thing under the cursor.',
      '  Drag a pick: move it on the floor (Alt: no snap).',
      '  The ring\'s knob: turn it (15° steps; Alt: free). The arrow: lift a lamp, camera, mark or the focus.',
      '  Drag on nothing: orbit. Right or middle drag: pan. Wheel: zoom to the cursor. Double-click: frame it.',
      '  Drag a piece from the Library onto the picture to put it there.',
      '  Right-click: what can be done to what is under the cursor, or a mark, camera, lamp or piece on the floor there.',
      '',
      'Keys',
      '  Arrows: nudge 5 cm (Shift: 50 cm).  Q / E: turn 15° (Shift: 1°).',
      '  Delete: take out.  Ctrl+D: copy beside.  M: mirrored copy across the middle.',
      '  Ctrl+C / Ctrl+V: copy, paste at the cursor.  Ctrl+A: pick every piece.  Esc: pick nothing.',
      '  F: frame the picks (nothing picked: the whole set).  H: hide the picks.  Alt+H: show everything.',
      '  L: lock the picks.  T: top.  C: next camera.  W: work camera.',
      '  Ctrl+Z / Ctrl+Y: undo and redo (every tab).  Ctrl+S: save.',
    ].join('\n'));
  }

  // ── The side panel: outliner, library, dressing ──
  function side() {
    const el = $('scene-side');
    if (!el || S.tab !== 'set') return;
    if (E.side === 'pose' && !stageSeq()) E.side = 'outline';
    const tabs = h('div', { class: 'side-tabs' }, ...[['outline', 'Outliner'], ['library', 'Library'], ['dress', 'Dressing'], ...(stageSeq() ? [['pose', 'Pose']] : [])].map(([k, l]) => h('button', { class: E.side === k ? 'on' : '', onclick: () => { if (k !== 'pose' && E.posing) posing(false); E.side = k; side(); } }, l)));
    const body = h('div', { class: 'side-body' });
    if (E.side === 'outline') outliner(body); else if (E.side === 'library') library(body); else if (E.side === 'pose') { if (!E.posing) { E.posing = true; bar(); } pose.panel(body); } else dressing(body);
    el.replaceChildren(tabs, body);
  }
  function row(ref, text, { sub: note = '', hideable = true, cls = '' } = {}) {
    const k = keyOf(ref), hid = E.hidden.has(k), lock = E.locked.has(k);
    return h('div', { class: `orow${isSel(ref) ? ' on' : ''}${hid ? ' hid' : ''} ${cls}`, onclick: (e) => select([ref], { add: e.shiftKey || e.ctrlKey || e.metaKey }), ondblclick: () => { select([ref]); frameOn([ref]); } },
      hideable ? h('button', { class: 'ico', title: hid ? 'Show it' : 'Hide it (here only, never saved)', onclick: (e) => { e.stopPropagation(); if (hid) E.hidden.delete(k); else E.hidden.add(k); changed(); } }, hid ? '◌' : '●') : h('span', { class: 'ico' }),
      h('button', { class: 'ico', title: lock ? 'Unlock it' : 'Lock it: it can\'t be dragged', onclick: (e) => { e.stopPropagation(); if (lock) E.locked.delete(k); else E.locked.add(k); side(); } }, lock ? '🔒' : '·'),
      h('span', { class: 'oname' }, text), note ? h('span', { class: 'onote' }, note) : null);
  }
  function outliner(body) {
    const m = model();
    if (!m) return;
    const v = m.view, r = raw(), f = E.filter.toLowerCase(), ok = (s) => !f || String(s).toLowerCase().includes(f);
    body.append(h('input', { type: 'text', placeholder: 'Filter…', value: E.filter, oninput: (e) => { E.filter = e.target.value; const at = e.target.selectionStart; side(); const i = $('scene-side').querySelector('input'); i.focus(); i.setSelectionRange(at, at); } }));
    const head = (t, n) => h('h5', {}, t, h('span', {}, String(n)));
    const nBase = (v.pieces || []).length - (r?.base ? (r.pieces || []).length : (v.pieces || []).length);
    const pieces = (v.pieces || []).map((p, i) => [p, i]).filter(([p]) => ok(SET_PIECES[p.type]?.label || p.type) || ok(p.part || ''));
    body.append(head('Pieces', pieces.length));
    for (const [p, i] of pieces) {
      const fixed = r?.base && i < nBase && !p.part;
      const e = m.entries.find((x) => x.ref.kind === 'piece' && x.ref.id === i), out = e && outside(e.box, v);
      body.append(row({ kind: 'piece', id: i }, SET_PIECES[p.type]?.label || p.type, { sub: out ? '⚠ outside the room' : p.part ? `◇ ${p.part}` : fixed ? 'fixed' : '', cls: `${fixed ? 'fixed' : ''}${out ? ' out' : ''}` }));
    }
    const props = m.entries.filter((e) => e.ref.kind === 'prop' && (ok(e.ref.id) || ok(e.p.type)));
    if (props.length || E.stage.seq) {
      body.append(head('Props at this beat', props.length));
      for (const e of props) body.append(row(e.ref, e.ref.id, { sub: SET_PIECES[e.p.type]?.label || e.p.type, hideable: false, cls: 'prop' }));
    }
    const env = m.entries.filter((e) => e.ref.kind === 'env');
    if (env.length) {
      body.append(head(`Scenery: ${ENVIRONMENTS[dressNow().scene]?.label || dressNow().scene}`, env.length));
      for (const e of env) if (ok(e.p.type)) body.append(row(e.ref, SET_PIECES[e.p.type]?.label || e.p.type, { sub: 'the environment\'s', hideable: false, cls: 'fixed' }));
    }
    const marks = Object.entries(v.marks || {}).filter(([k, mk]) => ok(k) || ok(mk.label || ''));
    body.append(head('Marks', marks.length));
    for (const [k, mk] of marks) body.append(row({ kind: 'mark', id: k }, mk.label || k, { sub: `${k} · ${mk.pose || 'sit'}` }));
    const cams = Object.entries(v.cameras || {}).filter(([k, c]) => ok(k) || ok(c.label || ''));
    body.append(head('Cameras', cams.length));
    for (const [k, c] of cams) body.append(row({ kind: 'camera', id: k }, c.label || k, { sub: k }));
    body.append(head('Light', (v.lamps || []).length + 1));
    (v.lamps || []).forEach((l, i) => body.append(row({ kind: 'lamp', id: i }, `Lamp ${i + 1}`, { sub: `×${l.k ?? 1}` })));
    body.append(row({ kind: 'focus', id: 0 }, 'Focus point', { sub: 'where a wide shot looks' }));
  }
  function library(body) {
    const f = E.lib.toLowerCase();
    const canProp = true;
    body.append(h('input', { type: 'text', placeholder: 'Find a piece…', value: E.lib, oninput: (e) => { E.lib = e.target.value; const at = e.target.selectionStart; side(); const i = $('scene-side').querySelector('input'); i.focus(); i.setSelectionRange(at, at); } }));
    body.append(h('div', { class: 'place-as' }, h('span', { class: 'hint' }, 'Put it in as'),
      h('button', { class: E.place === 'piece' ? 'on' : '', title: 'A piece of the set itself, saved with the set', onclick: () => { E.place = 'piece'; side(); } }, 'Set piece'),
      canProp ? h('button', { class: E.place === 'prop' ? 'on' : '', title: E.stage.seq ? 'A prop this beat puts on the stage, saved with the sequence' : 'A prop in the trial dressing (not saved: pick a sequence under Stage to keep it)', onclick: () => { E.place = 'prop'; side(); } }, 'Prop') : null));
    body.append(h('p', { class: 'hint' }, 'Drag one onto the picture, or click to put it where the view is looking.'));
    const shelves = new Map();
    for (const [k, rowp] of Object.entries(SET_PIECES)) {
      if (f && !rowp.label.toLowerCase().includes(f) && !k.includes(f)) continue;
      const s = shelfOf(k);
      if (!shelves.has(s)) shelves.set(s, []);
      shelves.get(s).push([k, rowp]);
    }
    for (const [s, list] of shelves) {
      body.append(h('h5', {}, s, h('span', {}, String(list.length))));
      for (const [k, rowp] of list.sort((a, b) => a[1].label.localeCompare(b[1].label))) {
        body.append(h('div', { class: 'lib', draggable: true, title: k, ondragstart: (e) => { e.dataTransfer.setData('text/x-set-piece', k); e.dataTransfer.effectAllowed = 'copy'; }, onclick: () => { const at = E.pendingAt || lookPoint(); E.pendingAt = null; place(k, at); } }, rowp.label));
      }
    }
  }
  // the floor point the view's looking at
  function lookPoint() {
    const cam = viewCam();
    if (!cam || !overlay) return [0, 4];
    const p = onPlane(ray(cam, overlay.width / 2, overlay.height * 0.6), 0), v = view(), w = (v?.room?.w || 10) / 2, d = v?.room?.d || 8;
    return p ? [Math.max(-w, Math.min(w, p[0])), Math.max(0, Math.min(d, p[2]))] : [0, d / 2];
  }
  function dressing(body) {
    const q = stageSeq(), d = dressNow(), b = dressBeats()[dressBeat()];
    body.append(h('p', { class: 'hint' }, q ? `Dressing ${q.name} at beat ${dressBeat() + 1}. A change here plays from this beat on.` : 'A trial dressing on the set alone. It isn\'t saved: pick a sequence under Stage to dress one of its beats.'));
    const own = (b?.dress || []).find((c) => c.scene);
    const pick = { scene: own ? own.scene : '', time: own?.time || '', weather: own?.weather || '' };
    const env = h('select', { onchange: (e) => { ctx.checkpoint(); setScene(e.target.value, pick.time, pick.weather); ctx.commit(); side(); } });
    env.add(new Option(q && dressBeat() > 0 ? `As before (${ENVIRONMENTS[dressAt(dressBeats(), dressBeat() - 1).scene]?.label || 'nothing'})` : 'Nothing loaded', '', false, !own));
    for (const [k, en] of Object.entries(ENVIRONMENTS)) env.add(new Option(en.label, k, false, own?.scene === k));
    body.append(field('Environment on the cyc', env));
    if (own) {
      const sel = (key, opts) => { const s = h('select', { onchange: (e) => { ctx.checkpoint(); pick[key] = e.target.value; setScene(pick.scene, pick.time, pick.weather); ctx.commit(); } }); for (const o of opts) s.add(new Option(o || '(any)', o, false, pick[key] === o)); return s; };
      body.append(h('div', { class: 'two' }, field('Time', sel('time', TIMES)), field('Weather', sel('weather', WEATHERS))));
      body.append(h('p', { class: 'hint' }, 'A new scene strikes every prop not kept.'));
    }
    const props = Object.entries(d.props || {});
    body.append(h('h5', {}, 'On the stage', h('span', {}, String(props.length))));
    for (const [pid, p] of props) {
      const ref = { kind: 'prop', id: pid };
      body.append(h('div', { class: `orow prop${isSel(ref) ? ' on' : ''}`, onclick: () => select([ref]) },
        h('span', { class: 'oname' }, pid), h('span', { class: 'onote' }, `${SET_PIECES[p.kind]?.label || p.kind} · ${Array.isArray(p.at) ? p.at.map((n) => (+n).toFixed(1)).join(', ') : p.at}`),
        h('label', { class: 'ico', title: 'Kept: stays through a new scene', onclick: (e) => e.stopPropagation() }, h('input', { type: 'checkbox', checked: !!p.keep, onchange: (e) => { ctx.checkpoint(); propChange(pid, { keep: e.target.checked || undefined }); ctx.commit(); } })),
        h('button', { class: 'ico', title: 'Strike it from this beat on', onclick: (e) => { e.stopPropagation(); ctx.checkpoint(); strike(pid); ctx.commit(); select([]); } }, '✕')));
    }
    if (props.length) body.append(h('button', { onclick: () => { ctx.checkpoint(); const bb = dressBeats()[dressBeat()]; (bb.dress ||= []).push({ strike: 'all' }); dressTouched(); ctx.commit(); select([]); } }, 'Strike them all'));
    const addSel = h('select', { onchange: (e) => { const k = e.target.value; e.target.value = ''; if (!k) return; ctx.checkpoint(); const p = addProp(k, lookPoint()); ctx.commit(); if (p) select([p]); } });
    addSel.add(new Option('+ A prop…', ''));
    for (const [k, rowp] of Object.entries(SET_PIECES).sort((a, b) => a[1].label.localeCompare(b[1].label))) addSel.add(new Option(rowp.label, k));
    body.append(addSel);
    if (b?.dress?.length) {
      body.append(h('h5', {}, 'This beat\'s changes', h('span', {}, String(b.dress.length))));
      b.dress.forEach((c, i) => body.append(h('div', { class: 'orow' }, h('span', { class: 'oname' }, c.scene ? `SCENE ${c.scene}${c.time ? ` ${c.time}` : ''}${c.weather ? ` ${c.weather}` : ''}` : c.prop ? `PROP ${c.prop.id} ${c.prop.kind}` : `STRIKE ${c.strike}`),
        h('button', { class: 'ico', title: 'Take this change out', onclick: () => { ctx.checkpoint(); b.dress.splice(i, 1); if (!b.dress.length) delete b.dress; dressTouched(); ctx.commit(); side(); } }, '✕'))));
    }
  }

  // ── The inspector's part: transform, props, lamps, the focus ──
  function inspectorTop(box) {
    const p = S.pick;
    if (S.tab !== 'set') return false;
    const doc = raw(), num = (val, set, step = 0.05) => h('input', { type: 'number', step, value: val ?? '', onfocus: () => ctx.checkpoint(), onchange: () => ctx.commit(), oninput: (e) => { if (e.target.value === '') return; set(+e.target.value); changed({ forms: false }); } });
    if (E.sel.length > 1) {
      box.append(h('div', { class: 'group' }, h('h4', {}, `${E.sel.length} picked`),
        h('div', { class: 'row-actions' }, h('button', { onclick: () => duplicate() }, 'Copy beside'), h('button', { onclick: () => duplicate(true) }, 'Mirrored copy'), h('button', { onclick: removeSel }, 'Take out'), h('button', { onclick: () => frameOn() }, 'Frame')),
        h('div', { class: 'row-actions', style: 'margin-top:6px' }, ...[['Line up across', 1], ['Line up back', 0]].map(([l, a]) => h('button', { title: 'Put them all at the first one\'s ' + (a ? 'depth' : 'across'), onclick: () => { ctx.checkpoint(); const first = posOf(E.sel[0]); for (const q of E.sel.filter(movable)) { const at = posOf(q); if (at) setPos(q, a ? [at[0], first[1]] : [first[0], at[1]]); } changed(); ctx.commit(); } }, l)),
          h('button', { title: 'Space them evenly across, between the outermost two', onclick: () => { ctx.checkpoint(); const list = E.sel.filter(movable).map((q) => ({ q, at: posOf(q) })).filter((x) => x.at).sort((a, b) => a.at[0] - b.at[0]); const n = list.length; if (n > 2) { const a = list[0].at[0], z = list[n - 1].at[0]; list.forEach((x, i) => setPos(x.q, [a + (z - a) * i / (n - 1), x.at[1]])); } changed(); ctx.commit(); } }, 'Space evenly'))));
      return true;
    }
    if (!p) return false;
    const at = posOf(p), mv = movable(p);
    const where = () => h('div', { class: 'two', style: 'grid-template-columns:1fr 1fr 1fr' },
      field('Across', mv ? num(at?.[0], (x) => setPos(p, [x, posOf(p)[1]])) : h('span', {}, at?.[0]?.toFixed(2) ?? '')),
      field('Back', mv ? num(at?.[1], (x) => setPos(p, [posOf(p)[0], x])) : h('span', {}, at?.[1]?.toFixed(2) ?? '')),
      turnable(p) ? field('Facing (°)', num(yawOf(p) ?? 0, (x) => setYaw(p, x), 5)) : h('span', {}));
    const tools = () => h('div', { class: 'row-actions' }, h('button', { title: 'Ctrl+D', onclick: () => duplicate() }, 'Copy beside'), h('button', { title: 'M', onclick: () => duplicate(true) }, 'Mirrored copy'), h('button', { title: 'F', onclick: () => frameOn() }, 'Frame'), h('button', { title: 'Delete', onclick: removeSel }, 'Take out'));
    if (p.kind === 'piece' || p.kind === 'mark' || p.kind === 'camera') {
      if (at) box.append(h('div', { class: 'group' }, h('h4', {}, 'Where'), where(), tools(),
        p.kind === 'camera' ? h('div', { class: 'row-actions', style: 'margin-top:6px' },
          h('button', { title: 'Look through it', onclick: () => { E.mode = `cam:${p.id}`; bar(); } }, 'Look through'),
          h('button', { title: 'Stand it where the work camera is, at its height', onclick: () => { const c = workCam(); const o = ctx.editable('camera', p.id); if (!o) return; ctx.checkpoint(); o.at = [r2(c.eye[0]), r2(c.eye[2])]; o.h = r2(Math.max(0.2, c.eye[1])); ctx.touch(raw()); changed(); ctx.commit(); } }, 'Put it where I\'m looking from')) : null));
      return false;
    }
    if (p.kind === 'prop') {
      const pr = propNow(p.id), pp = propPiece(p.id), g = h('div', { class: 'group' });
      if (!pr) { S.pick = null; return false; }
      g.append(h('h4', {}, `Prop ${p.id}`), h('p', { class: 'hint' }, `${SET_PIECES[pr.kind]?.label || pr.kind}. A change plays from ${E.stage.seq ? `beat ${dressBeat() + 1}` : 'the trial'} on.`));
      const spot = h('select', { onfocus: () => ctx.checkpoint(), onchange: (e) => { if (e.target.value) { propChange(p.id, { at: e.target.value }); ctx.commit(); changed(); } } });
      spot.add(new Option(Array.isArray(pr.at) ? 'At its own place' : '', '', false, Array.isArray(pr.at)));
      for (const s of SPOT_NAMES) spot.add(new Option(`Spot ${s}`, s, false, pr.at === s));
      for (const [k, mk] of Object.entries(view().marks || {})) spot.add(new Option(`By mark ${mk.label || k}`, k, false, pr.at === k));
      const kind = h('select', { onfocus: () => ctx.checkpoint(), onchange: (e) => { propChange(p.id, { kind: e.target.value }); ctx.commit(); changed(); } });
      for (const [k, rowp] of Object.entries(SET_PIECES).sort((a, b) => a[1].label.localeCompare(b[1].label))) kind.add(new Option(rowp.label, k, false, k === pr.kind));
      g.append(field('It\'s a', kind), field('Stands', spot), where(),
        h('label', { class: 'field' }, h('input', { type: 'checkbox', checked: !!pr.keep, onchange: (e) => { ctx.checkpoint(); propChange(p.id, { keep: e.target.checked || undefined }); ctx.commit(); } }), ' Kept: it stays through a new scene'),
        tools());
      void pp;
      box.append(g);
      return true;
    }
    if (p.kind === 'lamp') {
      const l = view().lamps?.[p.id];
      if (!l) { S.pick = null; return false; }
      box.append(h('div', { class: 'group' }, h('h4', {}, `Lamp ${p.id + 1}`),
        doc?.base && !doc.lamps ? h('p', { class: 'hint' }, `Lit as ${doc.base} is. A change here lights this skin its own way.`) : null,
        h('div', { class: 'two', style: 'grid-template-columns:1fr 1fr 1fr' },
          field('Across', num(l.p[0], (x) => { const L = lampsRaw()[p.id]; L.p = [x, L.p[1], L.p[2]]; ctx.touch(raw()); })),
          field('Up', num(l.p[1], (x) => { const L = lampsRaw()[p.id]; L.p = [L.p[0], x, L.p[2]]; ctx.touch(raw()); })),
          field('Back', num(l.p[2], (x) => { const L = lampsRaw()[p.id]; L.p = [L.p[0], L.p[1], x]; ctx.touch(raw()); }))),
        field('Brightness', h('input', { type: 'range', min: 0, max: 3, step: 0.05, value: l.k ?? 1, onpointerdown: () => ctx.checkpoint(), onchange: () => ctx.commit(), oninput: (e) => { lampsRaw()[p.id].k = +e.target.value; ctx.touch(raw()); changed({ forms: false }); } })),
        h('p', { class: 'hint' }, 'Up to six lamps light a set.'), tools()));
      return true;
    }
    if (p.kind === 'focus') {
      const f = view().focus || [0, 1.1, (view().room?.d || 8) / 2];
      box.append(h('div', { class: 'group' }, h('h4', {}, 'Focus point'), h('p', { class: 'hint' }, 'Where a wide or full shot looks, and what the whole-set framing centres on.'),
        h('div', { class: 'two', style: 'grid-template-columns:1fr 1fr 1fr' },
          field('Across', num(f[0], (x) => { focusRaw()[0] = x; ctx.touch(raw()); })), field('Up', num(f[1], (x) => { focusRaw()[1] = x; ctx.touch(raw()); })), field('Back', num(f[2], (x) => { focusRaw()[2] = x; ctx.touch(raw()); })))));
      return true;
    }
    if (p.kind === 'env') {
      const e = model()?.entries.find((x) => same(x.ref, p));
      box.append(h('div', { class: 'group' }, h('h4', {}, SET_PIECES[e?.p.type]?.label || 'Scenery'), h('p', { class: 'hint' }, `Part of the ${ENVIRONMENTS[dressNow().scene]?.label || 'environment'} on the cyc. It's laid out by client/shared/stage-dress.js, so it moves with the environment, not here.`)));
      return true;
    }
    return false;
  }

  // ── Keys ──
  function keydown(e) {
    if (S.tab !== 'set') return false;
    const k = e.key, ctl = e.ctrlKey || e.metaKey;
    if (E.posing && !ctl && pose.keydown(e)) return true;
    if (ctl && (k === 'd' || k === 'D')) { duplicate(); return true; }
    if (ctl && (k === 'c' || k === 'C')) { copy(); return true; }
    if (ctl && (k === 'v' || k === 'V')) { paste(); return true; }
    if (ctl && (k === 'a' || k === 'A')) { select((view()?.pieces || []).map((p, i) => ({ kind: 'piece', id: i }))); return true; }
    if (ctl) return false;
    const step = e.shiftKey ? 0.5 : 0.05;
    // the arrows move it the way it looks on the screen: left is left whichever way you're facing
    const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[k];
    if (arrow && E.sel.length) {
      // screen right is the camera's r, screen up its forward along the floor; the move takes the room
      // axis nearest that, so a nudge never goes off the grid
      const b = basis(viewCam()), du = arrow[0] * b.r[0] + arrow[1] * b.f[0], dv = arrow[0] * b.r[2] + arrow[1] * b.f[2];
      if (Math.abs(du) > Math.abs(dv)) nudge(Math.sign(du) * step, 0); else nudge(0, Math.sign(dv) * step);
      return true;
    }
    if (k === 'Delete' || k === 'Backspace') { removeSel(); return true; }
    if (k === 'Escape') { if (menu) closeMenu(); else select([]); return true; }
    if (k === 'q' || k === 'Q') { rotate(e.shiftKey ? 1 : 15); return true; }
    if (k === 'e' || k === 'E') { rotate(e.shiftKey ? -1 : -15); return true; }
    if (k === 'f' || k === 'F') { frameOn(); return true; }
    if (k === 'm' || k === 'M') { duplicate(true); return true; }
    if ((k === 'h' || k === 'H') && e.altKey) { E.hidden.clear(); changed(); return true; }
    if (k === 'h' || k === 'H') { for (const p of E.sel) E.hidden.add(keyOf(p)); select([]); changed(); return true; }
    if (k === 'l' || k === 'L') { for (const p of E.sel) { const kk = keyOf(p); if (E.locked.has(kk)) E.locked.delete(kk); else E.locked.add(kk); } side(); return true; }
    if (k === 't' || k === 'T') { toWork(); E.cam.pitch = -1.52; E.cam.yaw = 0; bar(); return true; }
    if (k === 'w' || k === 'W') { E.mode = 'work'; bar(); return true; }
    if (k === 'c' || k === 'C') { const ids = Object.keys(view()?.cameras || {}); if (ids.length) { const i = ids.indexOf(E.mode.slice(4)); E.mode = `cam:${ids[(i + 1) % ids.length]}`; bar(); } return true; }
    return false;
  }

  // ── Mounting, and what the Studio asks for ──
  function mount() {
    const mon = $('monitor');
    overlay = h('canvas', { class: 'scene-overlay', tabIndex: 0 });
    pipCanvas = h('canvas', { class: 'scene-pip', width: 320, height: 180, hidden: true });
    pipLabel = h('div', { class: 'scene-pip-label', hidden: true });
    mon.append(overlay, pipCanvas, pipLabel);
    document.addEventListener('pointerdown', (e) => { if (menu && !menu.contains(e.target)) closeMenu(); }, true);
    octx = overlay.getContext('2d');
    overlay.addEventListener('pointerdown', down);
    overlay.addEventListener('pointermove', move);
    overlay.addEventListener('pointerup', up);
    overlay.addEventListener('pointercancel', up);
    overlay.addEventListener('wheel', wheel, { passive: false });
    overlay.addEventListener('contextmenu', (e) => e.preventDefault());
    overlay.addEventListener('dblclick', (e) => { const [x, y] = pt(e), hit = hits(x, y)[0]; if (hit) { select([hit]); frameOn([hit]); } });
    overlay.addEventListener('pointerleave', () => { E.hover = null; });
    let dragType = '';
    // the data of a drag can't be read until the drop, so the Library says which piece it is as it starts
    document.addEventListener('dragstart', (e) => { dragType = e.target?.title && SET_PIECES[e.target.title] ? e.target.title : ''; });
    document.addEventListener('dragend', () => { dragType = ''; E.ghost = null; });
    overlay.addEventListener('dragover', (e) => {
      if (![...e.dataTransfer.types].includes('text/x-set-piece')) return;
      e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; move(e);
      const [x, y] = pt(e), cam = viewCam(), hp = cam && onPlane(ray(cam, x, y), 0);
      E.ghost = dragType && hp ? { type: dragType, at: [snapTo(hp[0], E.snap), snapTo(hp[2], E.snap)] } : null;
    });
    overlay.addEventListener('dragleave', () => { E.ghost = null; });
    overlay.addEventListener('drop', (e) => {
      const k = e.dataTransfer.getData('text/x-set-piece');
      E.ghost = null;
      if (!k) return;
      e.preventDefault();
      const [x, y] = pt(e), cam = viewCam(), hp = cam && onPlane(ray(cam, x, y), 0);
      place(k, hp ? [snapTo(hp[0], E.snap), snapTo(hp[2], E.snap)] : lookPoint());
    });
  }
  // the Scene tab opens on a set: the view starts at home unless it's the same set as last time
  function open() {
    const r = raw();
    overlay.hidden = false;
    if (!E.cam || E.setId !== r?.id) {
      home();
      E.mode = 'work'; E.hidden.clear(); E.locked.clear(); E.sel = S.pick ? [S.pick] : [];
      if (E.setId !== r?.id) { E.stage = { seq: null, beat: 0 }; E.trial.dress = []; }
      E.setId = r?.id;
    }
    invalidate();
    $('plan-wrap').hidden = !E.plan;
    bar(); side();
  }
  // open the stage as a sequence has it at a beat (the Sequence tab's button)
  function stageAt(seqId, beat) { E.stage = { seq: seqId, beat }; E.setId = S.docs.get(seqId)?.set; if (!E.cam) home(); E.mode = 'work'; }
  function close() { pose.stop(); closeMenu(); if (overlay) overlay.hidden = true; if (pipCanvas) pipCanvas.hidden = true; if (pipLabel) pipLabel.hidden = true; }
  // what the player loads on the Scene tab
  function loadArgs() {
    const set = stageSet(), q = stageSeq();
    if (q) return { seq: q, set, cast: ctx.castFor(q), data: ctx.dataNow(), seed: 'studio', beat: dressBeat() };
    const roles = {};
    if (E.people) for (const k of Object.keys(set?.marks || {})) roles[k] = { mark: k, label: k };
    E.trial.shot = { cam: Object.keys(set?.cameras || {})[0] || '', frame: 'full' };
    const seq = { id: 'preview', roles, beats: [E.trial] };
    return { seq, set, cast: Object.fromEntries(Object.keys(roles).map((r) => [r, { id: `studio-${r}`, name: r }])), data: ctx.dataNow(), seed: 'studio', beat: 0 };
  }
  // the Studio's undo put the documents back: what's picked may not be there any more
  function reset() {
    invalidate();
    const v = view();
    E.sel = E.sel.filter((p) => (p.kind === 'piece' ? !!v?.pieces?.[p.id] : p.kind === 'mark' ? !!v?.marks?.[p.id] : p.kind === 'camera' ? !!v?.cameras?.[p.id] : p.kind === 'lamp' ? !!v?.lamps?.[p.id] : p.kind === 'prop' ? !!propNow(p.id) : true));
    S.pick = E.sel[E.sel.length - 1] || null;
    if (S.tab === 'set') { restage(); bar(); side(); }
  }

  // for scripts/shapes/scene-editor.mjs, which drives it with no browser
  const _t = { pose: { ...pose._t, down: pose.down, move: pose.move, up: pose.up }, posing, model, project, ray, onPlane, hits, viewCam, posOf, pointOf, setPos, setYaw, yawOf, addPiece, addProp, propChange, strike, setScene, putBack, grab, removeSel, dressNow, movable, turnable, handles, overlay: (w, hh) => { overlay = { width: w, height: hh }; } };
  return { _t, E, mount, open, close, frame, bar, side, invalidate, inspectorTop, keydown, loadArgs, playerView, pipView, get pip() { return pipCanvas; }, fromPlan, stageAt, reset, select };
}
