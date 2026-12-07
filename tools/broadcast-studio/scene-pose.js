// THE POSE EDITOR: the Scene tab's Pose mode. The cast of a sequence, on their marks at one of its beats, posed by
// hand: drag a hand, a foot or the head and the limb follows (pose-keys.js `reach`, on the actor rig's own joints),
// fine-turn a joint with its sliders, and key it at points through the beat on a timeline, eased between. It writes
// the beat's `pose` (client/shared/pose-keys.js), which the sequence player lays on the act's clip as it plays, on the
// TV as here. It doesn't know what draws the figure: the rig is actor3d.js's and the picture is whatever the player
// draws with.

import { ACTOR_BONES, actorPoseAt, actorPoseJoints } from '/client/game/js/panels/actor3d.js';
import { POSE_BONES, EASES, IK_CHAINS, sampleTrack, setKey, mirrorSample, layPose, limitBreaks, reach } from '/client/shared/pose-keys.js';

const RIG = { bones: ACTOR_BONES, joints: actorPoseJoints };
const PARENT = { spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', uarmL: 'chest', farmL: 'uarmL', handL: 'farmL', uarmR: 'chest', farmR: 'uarmR', handR: 'farmR', thighL: 'pelvis', shinL: 'thighL', footL: 'shinL', toeL: 'footL', thighR: 'pelvis', shinR: 'thighR', footR: 'shinR', toeR: 'footR' };
// the joints you can take hold of: the ends move a chain, the rest turn; the hips move the whole body
const GRAB = ['head', 'neck', 'chest', 'pelvis', 'uarmL', 'farmL', 'handL', 'uarmR', 'farmR', 'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'];
const AXES = ['Tip (x)', 'Turn (y)', 'Lean (z)'];
const COL = { bone: 'rgba(127,209,138,0.55)', mine: '#7fd18a', joint: '#dfe3ea', sel: '#e8c070', bad: '#ff7a6b', before: 'rgba(199,146,234,0.55)', after: 'rgba(57,160,255,0.55)', key: '#e8c070' };

export function createPoseEditor(api) {
  const { S, h, field, ctx, E, project, ray, basis } = api;
  const P = { role: null, joint: null, drag: null, loop: false, clip: null, ghosts: true };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  // ── The beat and who's on it ──
  const seq = () => api.stageSeq();
  const beat = () => seq()?.beats[api.beatIndex()] || null;
  const player = () => ctx.player();
  const item = () => player()?.state?.tl.find((x) => x.i === api.beatIndex()) || null;
  const roles = () => Object.keys(seq()?.roles || {}).filter((r) => player()?.bodies.has(r));
  const bodyOf = (r) => player()?.bodies.get(r) || null;
  const track = (r = P.role, make = false) => { const b = beat(); if (!b || !r) return null; if (!make) return b.pose?.[r] || null; return ((b.pose ||= {})[r] ||= { keys: [] }); };
  // how far through the beat the playhead is
  const kNow = () => { const it = item(), p = player(); return it && p ? Math.max(0, Math.min(1, (p.time - it.t0) / Math.max(0.01, it.dur))) : 0; };
  const seekK = (k) => { const it = item(), p = player(); if (!it || !p) return; p.pause(); p.seek(it.t0 + Math.max(0, Math.min(0.999, k)) * it.dur); };
  const keyAt = (k, tr = track()) => (tr?.keys || []).find((x) => Math.abs(x.t - k) < 0.005) || null;

  // ── The body's frame (as the figure is placed: x its left, y up, z its front) ──
  function frameOf(b) {
    const s = Math.sin(b.yaw), c = Math.cos(b.yaw);
    return { O: [b.at[0], b.lift || 0, b.at[1]], AX: [c, 0, -s], AZ: [s, 0, c] };
  }
  const toWorld = (F, l) => [F.O[0] + l[0] * F.AX[0] + l[2] * F.AZ[0], F.O[1] + l[1], F.O[2] + l[0] * F.AX[2] + l[2] * F.AZ[2]];
  const toLocal = (F, w) => { const d = sub(w, F.O); return [dot(d, F.AX), d[1], dot(d, F.AZ)]; };
  const baseOf = (b) => actorPoseAt(b.base, b.basePhase);
  // the sample the body has now: the keys at the playhead, or nothing keyed
  const sampleNow = (r = P.role) => sampleTrack(track(r), kNow());
  function jointsOf(r, sample = sampleNow(r)) {
    const b = bodyOf(r);
    if (!b) return null;
    const F = frameOf(b), pose = layPose(baseOf(b), sample, RIG), J = actorPoseJoints(pose);
    return { F, pose, world: Object.fromEntries(ACTOR_BONES.map((n, i) => [n, toWorld(F, J[i])])) };
  }

  // ── Keying: an edit at the playhead goes in the key there, made if there isn't one ──
  function edit(fn) {
    const tr = track(P.role, true), k = kNow();
    const key = keyAt(k, tr);
    const s = key ? sampleTrack({ keys: [key] }, 0) : sampleTrack(tr, k);
    const out = fn(s) || s;
    setKey(tr, key ? key.t : k, out, key?.ease || null);
    ctx.touch(seq());
  }

  // ── Pointer: a joint first, else this mode leaves the click to the scene editor ──
  function hitJoint(x, y) {
    const cam = api.viewCam();
    let best = null;
    for (const r of roles()) {
      const J = jointsOf(r);
      if (!J) continue;
      for (const n of GRAB) {
        const s = project(cam, J.world[n]);
        if (!s) continue;
        const d = Math.hypot(s[0] - x, s[1] - y) - (r === P.role ? 3 : 0);
        if (d < 11 && (!best || d < best.d)) best = { r, n, d, w: J.world[n] };
      }
    }
    return best;
  }
  function down(e, x, y) {
    const hit = hitJoint(x, y);
    if (!hit) return false;
    if (P.role !== hit.r || P.joint !== hit.n) { P.role = hit.r; P.joint = hit.n; api.side(); }
    ctx.checkpoint();
    const cam = api.viewCam(), b = basis(cam);
    // dragged in the plane through the joint that faces the camera
    P.drag = { n: hit.n, plane: { p: hit.w, n: b.f }, start: hit.w, moved: false, x, y, rootAt: (sampleNow().root || [0, 0, 0]).slice() };
    return true;
  }
  function move(e, x, y) {
    if (!P.drag) return false;
    if (Math.hypot(x - P.drag.x, y - P.drag.y) > 2) P.drag.moved = true;
    if (!P.drag.moved) return true;
    const rr = ray(api.viewCam(), x, y), pl = P.drag.plane, den = dot(rr.d, pl.n);
    if (Math.abs(den) < 1e-6) return true;
    const t = dot(sub(pl.p, rr.o), pl.n) / den;
    if (!(t > 0)) return true;
    const w = [rr.o[0] + rr.d[0] * t, rr.o[1] + rr.d[1] * t, rr.o[2] + rr.d[2] * t];
    const b = bodyOf(P.role), F = frameOf(b);
    edit((s) => {
      if (P.drag.n === 'pelvis') {
        // the hips carry the body: moved by how far the cursor's gone, in its own frame
        const d0 = toLocal(F, P.drag.start), d1 = toLocal(F, w);
        s.root = [0, 1, 2].map((j) => Math.round((P.drag.rootAt[j] + d1[j] - d0[j]) * 1000) / 1000);
        return s;
      }
      return reach(baseOf(b), s, P.drag.n, toLocal(F, w), RIG);
    });
    return true;
  }
  function up() {
    if (!P.drag) return false;
    P.drag = null;
    ctx.commit();
    api.side();
    return true;
  }

  // ── Drawing: every one's bones faint, the one you're posing bright, the keys either side as ghosts ──
  function draw(g, cam, dpr, seg) {
    const dot2 = (w, r, col) => { const s = project(cam, w); if (!s) return; g.beginPath(); g.arc(s[0], s[1], r * dpr, 0, 7); g.fillStyle = col; g.fill(); };
    const bones = (W, col, lw) => { for (const [n, p] of Object.entries(PARENT)) seg(W[p], W[n], col, lw); };
    for (const r of roles()) {
      const J = jointsOf(r);
      if (!J) continue;
      const mine = r === P.role;
      if (mine && P.ghosts) {
        const tr = track(r), k = kNow(), keys = (tr?.keys || []);
        const before = [...keys].reverse().find((x) => x.t < k - 0.005), after = keys.find((x) => x.t > k + 0.005);
        if (before) bones(jointsOf(r, sampleTrack({ keys: [before] }, 0)).world, COL.before, 1);
        if (after) bones(jointsOf(r, sampleTrack({ keys: [after] }, 0)).world, COL.after, 1);
      }
      bones(J.world, mine ? COL.mine : COL.bone, mine ? 2 : 1);
      const bad = new Set(limitBreaks(J.pose, RIG).map((x) => x.bone));
      for (const n of GRAB) {
        const sel = mine && n === P.joint, chainEnd = !!IK_CHAINS[n] && /hand|foot|head|toe/.test(n);
        dot2(J.world[n], sel ? 6 : chainEnd ? 5 : 3.5, bad.has(n) ? COL.bad : sel ? COL.sel : mine ? COL.joint : 'rgba(223,227,234,0.5)');
      }
      if (mine) { const s = project(cam, [J.world.head[0], J.world.head[1] + 0.32, J.world.head[2]]); if (s) { g.font = `${11 * dpr}px system-ui`; g.textAlign = 'center'; g.fillStyle = COL.mine; g.fillText(seq()?.roles?.[r]?.label || r, s[0], s[1]); } }
    }
    if (P.tl?.isConnected) drawTimeline(P.tl);
    // playing the beat round and round
    const it = item(), p = player();
    if (P.loop && it && p) { if (!p.playing) p.play(); if (p.time >= it.t0 + it.dur - 0.03 || p.time < it.t0) p.seek(it.t0); }
  }

  // ── The panel ──
  function panel(body) {
    const q = seq();
    if (!q) { body.append(h('p', { class: 'hint' }, 'Posing is for a sequence\'s cast: pick one under Stage in the toolbar, then a beat.')); return; }
    const rs = roles();
    if (!rs.length) { body.append(h('p', { class: 'hint' }, 'Nobody is on a mark at this beat.')); return; }
    if (!P.role || !rs.includes(P.role)) P.role = rs[0];
    body.append(h('p', { class: 'hint' }, 'Drag a joint in the picture: a hand, foot or the head pulls its limb, the hips move the body. A change goes in the key at the playhead, made if there isn\'t one.'));
    const who = h('select', { onchange: (e) => { P.role = e.target.value; P.joint = null; panelAgain(); } });
    for (const r of rs) who.add(new Option(`${q.roles[r].label || r}${track(r)?.keys?.length ? ` (${track(r).keys.length} keys)` : ''}`, r, false, r === P.role));
    body.append(field('Posing', who));

    // the timeline: the beat end to end, its keys, and the playhead
    const tl = h('canvas', { class: 'pose-tl', width: 440, height: 64 });
    P.tl = tl;
    drawTimeline(tl);
    let tdrag = null;
    const kOf = (e) => { const r = tl.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left - 8) / (r.width - 16))); };
    tl.addEventListener('pointerdown', (e) => {
      tl.setPointerCapture(e.pointerId); P.loop = false;
      const k = kOf(e), tr = track(), near = (tr?.keys || []).find((x) => Math.abs(x.t - k) < 0.025);
      if (near) { ctx.checkpoint(); tdrag = near; seekK(near.t); } else seekK(k);
      drawTimeline(tl); renderJoint();
    });
    tl.addEventListener('pointermove', (e) => {
      if (!(e.buttons & 1)) return;
      const k = kOf(e);
      if (tdrag) { tdrag.t = Math.round(k * 1000) / 1000; track().keys.sort((a, b) => a.t - b.t); ctx.touch(q); }
      seekK(k); drawTimeline(tl); renderJoint();
    });
    tl.addEventListener('pointerup', () => { if (tdrag) ctx.commit(); tdrag = null; panelAgain(); });
    body.append(tl);
    const it = item();
    const jump = (d) => { const keys = track()?.keys || [], k = kNow(); const to = d < 0 ? [...keys].reverse().find((x) => x.t < k - 0.005) : keys.find((x) => x.t > k + 0.005); if (to) { seekK(to.t); panelAgain(); } };
    body.append(h('div', { class: 'row-actions' },
      h('button', { title: 'The key before ([)', onclick: () => jump(-1) }, '◆◀'),
      h('button', { title: 'Play the beat round and round', class: P.loop ? 'on' : '', onclick: () => { P.loop = !P.loop; if (!P.loop) player()?.pause(); panelAgain(); } }, P.loop ? '⏸' : '▶'),
      h('button', { title: 'The key after (])', onclick: () => jump(1) }, '▶◆'),
      h('span', { class: 'hint' }, it ? `${(kNow() * it.dur).toFixed(2)} of ${it.dur.toFixed(1)} s` : '')));

    const key = keyAt(kNow());
    const act = (label, title, fn, on = true) => (on ? h('button', { title, onclick: () => { ctx.checkpoint(); fn(); ctx.commit(); panelAgain(); } }, label) : null);
    body.append(h('h5', {}, key ? `Key at ${Math.round(key.t * 100)}%` : 'Between keys', h('span', {}, '')));
    body.append(h('div', { class: 'row-actions' },
      act('+ Key', 'A key here holding the pose as it is (K)', () => edit(() => null), !key),
      act('Take the key out', 'Delete this key', () => { const tr = track(); tr.keys = tr.keys.filter((x) => x !== key); if (!tr.keys.length) dropTrack(); ctx.touch(q); }, !!key),
      act('Mirror', 'Left for right: the pose here swapped side to side', () => edit((s) => mirrorSample(s))),
      act('Copy', 'Copy the pose here', () => { P.clip = sampleNow(); ctx.status('Pose copied'); }),
      act('Paste', 'Paste the copied pose here', () => edit(() => structuredClone(P.clip)), !!P.clip),
      act('Back to the act', 'Clear the pose here: the act\'s clip as it is', () => edit(() => ({ bones: {}, root: [0, 0, 0] })))));
    if (key) {
      const ez = h('select', { onfocus: () => ctx.checkpoint(), onchange: (e) => { if (e.target.value === 'smooth') delete key.ease; else key.ease = e.target.value; ctx.touch(q); ctx.commit(); } });
      for (const [k, l] of Object.entries(EASES)) ez.add(new Option(l, k, false, (key.ease || 'smooth') === k));
      body.append(field('On to the next key', ez));
    }
    const tr = track();
    const base = h('select', { onfocus: () => ctx.checkpoint(), onchange: (e) => { const t2 = track(P.role, true); if (e.target.value === 'still') t2.base = 'still'; else delete t2.base; ctx.touch(q); ctx.commit(); } });
    base.add(new Option('On the act as it plays', 'live', false, tr?.base !== 'still'));
    base.add(new Option('On its first frame, held', 'still', false, tr?.base === 'still'));
    body.append(field('The keys are laid', base));
    body.append(h('label', { class: 'field' }, h('input', { type: 'checkbox', checked: P.ghosts, onchange: (e) => { P.ghosts = e.target.checked; } }), ' Ghosts of the keys either side'));
    if (tr?.keys?.length) body.append(h('button', { title: 'Every key of this person on this beat', onclick: () => { if (!confirm('Take every key of this pose out?')) return; ctx.checkpoint(); dropTrack(); ctx.touch(q); ctx.commit(); panelAgain(); } }, 'Clear the whole pose'));
    jointBox = h('div', {});
    body.append(jointBox);
    renderJoint();
  }
  let jointBox = null;
  function dropTrack() { const b = beat(); if (!b?.pose) return; delete b.pose[P.role]; if (!Object.keys(b.pose).length) delete b.pose; }
  // the picked joint's turns, as sliders
  function renderJoint() {
    if (!jointBox) return;
    jointBox.replaceChildren();
    const n = P.joint;
    if (!n || !POSE_BONES[n]) { jointBox.append(h('p', { class: 'hint' }, 'Pick a joint in the picture to turn it by hand.')); return; }
    const row = POSE_BONES[n], s = sampleNow(), v = s.bones[n] || [0, 0, 0];
    const J = jointsOf(P.role), bad = J ? limitBreaks(J.pose, RIG).filter((x) => x.bone === n) : [];
    jointBox.append(h('h5', {}, row.label, h('span', {}, 'degrees on the act')));
    const axes = row.hinge ? [0] : [0, 1, 2];
    for (const a of axes) {
      const num = h('input', { type: 'number', step: 1, value: Math.round(v[a] * 10) / 10, onfocus: () => ctx.checkpoint(), onchange: () => ctx.commit(), oninput: (e) => { set(a, +e.target.value); rng.value = e.target.value; } });
      const rng = h('input', { type: 'range', min: -180, max: 180, step: 1, value: v[a], onpointerdown: () => ctx.checkpoint(), onchange: () => ctx.commit(), oninput: (e) => { set(a, +e.target.value); num.value = e.target.value; } });
      jointBox.append(h('div', { class: 'pose-axis' }, h('span', {}, row.hinge ? 'Bend' : AXES[a]), rng, num));
    }
    function set(a, val) { edit((s2) => { const b2 = (s2.bones[n] ||= [0, 0, 0]); b2[a] = val; return s2; }); }
    if (bad.length) jointBox.append(h('p', { class: 'problems' }, `Past what a ${row.label.toLowerCase()} does: ${bad.map((x) => `${['x', 'y', 'z'][x.axis]} ${x.deg}°`).join(', ')}`));
    jointBox.append(h('div', { class: 'row-actions' }, h('button', { onclick: () => { ctx.checkpoint(); edit((s2) => { delete s2.bones[n]; return s2; }); ctx.commit(); renderJoint(); } }, 'This joint back to the act')));
  }
  function drawTimeline(c) {
    const g = c.getContext('2d'), W = c.width, H = c.height, x = (k) => 16 + k * (W - 32);
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#1e222d'; g.fillRect(16, H / 2 - 3, W - 32, 6);
    // each other role's keys, small, under the line
    for (const r of roles()) if (r !== P.role) for (const k of track(r)?.keys || []) { g.fillStyle = '#5d6474'; g.fillRect(x(k.t) - 1.5, H / 2 + 10, 3, 6); }
    for (const k of track()?.keys || []) {
      const cx = x(k.t), on = Math.abs(k.t - kNow()) < 0.005;
      g.fillStyle = on ? '#e8c070' : '#c792ea';
      g.beginPath(); g.moveTo(cx, H / 2 - 9); g.lineTo(cx + 8, H / 2); g.lineTo(cx, H / 2 + 9); g.lineTo(cx - 8, H / 2); g.fill();
      if (k.ease === 'hold') { g.fillStyle = '#0e1016'; g.fillRect(cx - 3, H / 2 - 3, 6, 6); }
    }
    g.strokeStyle = '#39a0ff'; g.lineWidth = 2; g.beginPath(); g.moveTo(x(kNow()), 4); g.lineTo(x(kNow()), H - 4); g.stroke();
  }
  function panelAgain() { api.side(); }

  function keydown(e) {
    const k = e.key;
    if (k === 'k' || k === 'K') { ctx.checkpoint(); if (!keyAt(kNow())) edit(() => null); ctx.commit(); panelAgain(); return true; }
    if (k === '[' || k === ']') { const keys = track()?.keys || [], kk = kNow(); const to = k === '[' ? [...keys].reverse().find((x) => x.t < kk - 0.005) : keys.find((x) => x.t > kk + 0.005); if (to) { seekK(to.t); panelAgain(); } return true; }
    if (k === ',' || k === '.') { P.loop = false; seekK(kNow() + (k === ',' ? -0.02 : 0.02)); panelAgain(); return true; }
    if (k === 'Escape' && P.joint) { P.joint = null; panelAgain(); return true; }
    if (k === ' ') { P.loop = !P.loop; if (!P.loop) player()?.pause(); panelAgain(); return true; }
    return false;
  }
  function stop() { P.loop = false; P.drag = null; player()?.pause(); }

  return { P, down, move, up, draw, panel, keydown, stop, _t: { jointsOf, frameOf, toLocal, toWorld, edit, kNow, track } };
}
