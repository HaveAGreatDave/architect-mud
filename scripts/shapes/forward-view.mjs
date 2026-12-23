// WHAT A SEAT'S FORWARD VIEW SHOWS, MEASURED WITH NO BROWSER: the head level and straight ahead, on a 16:9
// frame, through the same projection the renderer uses (windshield.js makeCam, viewFocal, viewLatFocal, and
// the cockpit's horizon). For every control: is the whole of its drawn area and hit circle on the frame, how
// much of it does something nearer cover, does another control's circle cross it, and is it big enough to
// click. For every line of lettering: how much of it something nearer covers.
//
// Read by cockpit-forward.mjs (the gate) and by a survey: node scripts/shapes/cockpit-forward.mjs --table
import { shellFaces, shellProfileFor, freezeFaces } from '../../client/shared/interior-shell.js';
import { drakeHotspots } from '../../client/shared/interior-drake.js';
import { PANE } from '../../client/shared/interior-kit.js';
import { LEGEND_TRACE } from '../../client/shared/legend-font.js';

// The frame, in pixels, and the seat camera on it. `fm` is the seat's own lens (fovMul: 1.22 in a truck).
export const FRAME = { W: 1280, H: 720 };
const LAT = FRAME.W / 2 / 1.15 * 0.82, VERT = FRAME.W / (1200 / 560) * 0.55, HORIZON = FRAME.H * 0.45;
export const project = (p, fm = 1) => (p[1] > 0.02 ? [FRAME.W / 2 + p[0] / p[1] * LAT * fm, HORIZON - p[2] / p[1] * VERT * fm] : null);

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

// The first of `tris` nearer than `far` along the unit ray `d` from the eye, or 0.
function nearer(tris, d, far) {
  for (const T of tris) {
    const h = cross(d, T.e2), a = dot(T.e1, h);
    if (Math.abs(a) < 1e-12) continue;
    const s = [-T.a[0], -T.a[1], -T.a[2]], u = dot(s, h) / a;
    if (u < 0 || u > 1) continue;
    const q = cross(s, T.e1), v = dot(d, q) / a;
    if (v < 0 || u + v > 1) continue;
    const t = dot(T.e2, q) / a;
    if (t > 0.02 && t < far) return t;
  }
  return 0;
}
// Points over a disc: the centre and three rings of 8, 12 and 16.
const DISC = [[0, 0]];
for (const [r, n] of [[0.38, 8], [0.7, 12], [1, 16]]) for (let i = 0; i < n; i++) DISC.push([Math.cos(i / n * 2 * Math.PI) * r, Math.sin(i / n * 2 * Math.PI) * r]);

// The pilot's feet work the pedals and the doors are beside you: neither belongs on the board ahead.
export const EXEMPT = {
  kinds: { rudder: 'the pedals are under your feet, as in any aircraft, and Q and E work them' },
  ids: { 'ck:door': 'the door pull is on the door beside you', 'ck:out': 'OUT is on the open door beside you' },
};
export const exempt = (h) => EXEMPT.kinds[h.kind] || EXEMPT.ids[h.id] || null;

export const REST = { powered: true, engineOn: true, throttle: 0.5, rpm: 0.8, ias: 110, alt: 4500, hdg: 90, fuel: 0.6, hull: 1, hour: 12, gearDown: true, stickX: 0, stickY: 0, rudder: 0 };
// The game's own hit test takes 1.2 of a control's radius (cockpit.js hotAt), and never less than 8 px of it.
export const HIT = 1.2;
export const LIMITS = {
  covered: 0.10,      // share of a control's hit circle something nearer may cover
  label: 0.25,        // share of a line of lettering something nearer may cover
  minR: 12,           // a click target's hit radius on the frame: 24 px across, the usual floor for a pointer
  gap: 0.9,           // two controls' drawn circles must stand this share of their radii apart
};

// A truck's switches are what its cab says it has (cab-view.js ctlCells): every one there is, so both banks are full.
const cells = (keys) => keys.map((key) => ({ key, label: key, on: false, enabled: true }));
const TRUCK = { ctl: { left: cells(['key', 'heads', 'dome', 'jake', 'cruise', 'horn']), right: cells(['park', 'trailer', 'pump', 'exit', 'latch', 'galley']) } };

export function measureSeat(seat, live = REST) {
  if (seat.live) live = { ...live, ...seat.live };
  if (seat.cls === 'truck' && !live.ctl) live = { ...live, ...TRUCK };
  const P = shellProfileFor(seat.cls, seat.armed, seat.trim);
  if (!P) return null;
  const fm = (seat.view && seat.view.fovMul) || 1;
  const labels = new Map();
  const was = LEGEND_TRACE.label;
  LEGEND_TRACE.label = (str, foot, head, left, right) => labels.set(str + '@' + left.map((v) => v.toFixed(3)), { str, foot, head, left, right });
  let faces;
  // Twice: the Drake records where its levers landed while it draws them, and a memo needs a second go to settle.
  try { shellFaces(P, live, { rich: true }); faces = freezeFaces(shellFaces(P, live, { rich: true })); } finally { LEGEND_TRACE.label = was; }
  const hot = (typeof P.hotspots === 'function' ? P.hotspots(live) : seat.cls === 'drake' ? drakeHotspots(live) : []) || [];
  const at = (t) => (typeof P.hotspots === 'function' ? P.hotspots({ ...live, throttle: t }) : seat.cls === 'drake' ? drakeHotspots({ ...live, throttle: t }) : []) || [];
  const stops = [...at(0), ...at(1)];
  // Everything solid, as triangles with a bounding sphere. Glass and light you look through cover nothing.
  const tris = [];
  for (const f of faces) {
    if (f.rgb && PANE.has(f.rgb)) continue;
    for (let i = 1; i + 1 < f.p.length; i++) {
      const a = f.p[0], b = f.p[i], c = f.p[i + 1];
      const m = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      tris.push({ a, e1: sub(b, a), e2: sub(c, a), m, r: Math.max(Math.hypot(...sub(a, m)), Math.hypot(...sub(b, m)), Math.hypot(...sub(c, m))) });
    }
  }
  // The triangles that could stand between the eye and a disc of radius `R` at `p`.
  const between = (p, R) => {
    const L = Math.hypot(...p), D = unit(p);
    return tris.filter((T) => { const al = dot(T.m, D); if (al + T.r < 0.02 || al - T.r > L) return false; const o = Math.hypot(...sub(T.m, [D[0] * al, D[1] * al, D[2] * al])); return o <= T.r + R; });
  };
  const controls = hot.map((h) => {
    const L = Math.hypot(...h.p), D = unit(h.p), U = unit(cross(Math.abs(D[2]) < 0.95 ? [0, 0, 1] : [1, 0, 0], D)), V = cross(D, U);
    const c = project(h.p, fm), e = project([h.p[0] + h.r, h.p[1], h.p[2]], fm);
    const px = c && e ? Math.hypot(e[0] - c[0], e[1] - c[1]) : 0;
    const R = h.r * HIT, near = between(h.p, R), slack = Math.max(0.015, h.r * 1.2);
    let hit = 0, off = 0, by = 0;
    for (const [u, v] of DISC) {
      const q = [h.p[0] + (U[0] * u + V[0] * v) * R, h.p[1] + (U[1] * u + V[1] * v) * R, h.p[2] + (U[2] * u + V[2] * v) * R];
      const s = project(q, fm);
      if (!s || s[0] < 0 || s[0] > FRAME.W || s[1] < 0 || s[1] > FRAME.H) off++;
      const l = Math.hypot(...q), t = nearer(near, [q[0] / l, q[1] / l, q[2] / l], l - slack);
      if (t) { hit++; by = L - t; }
    }
    // A lever is judged where it stands at idle and at full as well: at half way it can be on the frame and never be again.
    if (h.kind === 'throttle') for (const q of stops.filter((s) => s.id === h.id)) {
      const s = project(q.p, fm), rim = s && project([q.p[0] + R, q.p[1], q.p[2]], fm), rx = s && rim ? rim[0] - s[0] : 0, ry = rx * VERT / LAT;
      const out = !s || s[0] - rx < 0 || s[0] + rx > FRAME.W || s[1] - ry < 0 || s[1] + ry > FRAME.H;
      if (out) off = Math.max(off, 1);
    }
    return { id: h.id, kind: h.kind, p: h.p, r: h.r, at: c, px, covered: hit / DISC.length, off: off / DISC.length, by, exempt: exempt(h) };
  });
  const words = [...labels.values()].map((w) => {
    const N = 9, up = sub(w.head, w.foot);
    const mid = [(w.left[0] + w.right[0]) / 2, (w.left[1] + w.right[1]) / 2, (w.left[2] + w.right[2]) / 2];
    const near = between(mid, Math.hypot(...sub(w.right, w.left)) / 2 + Math.hypot(...up));
    let hit = 0, on = 0, n = 0;
    for (let i = 0; i < N; i++) for (const k of [-0.3, 0.3]) {
      const t = i / (N - 1), q = [0, 1, 2].map((j) => w.left[j] + (w.right[j] - w.left[j]) * t + up[j] * k);
      const s = project(q, fm); n++;
      if (!s || s[0] < 0 || s[0] > FRAME.W || s[1] < 0 || s[1] > FRAME.H) continue;
      on++;
      const l = Math.hypot(...q);
      if (nearer(near, [q[0] / l, q[1] / l, q[2] / l], l - 0.012)) hit++;
    }
    return { str: w.str, at: project(mid, fm), on: on / n, covered: on ? hit / on : 0 };
  });
  return { P, controls, words, faces: faces.length, fm };
}

// The failures in a measured seat, one line each: { rule, key, msg }. `key` is what the ratchet counts.
export function faultsOf(M) {
  const out = [], C = M.controls.filter((c) => !c.exempt);
  const pct = (v) => Math.round(v * 100) + '%';
  for (const c of C) {
    if (c.off > 0) out.push({ rule: 'outside', key: c.id, at: c, msg: c.id + ' is outside the forward view (' + pct(c.off) + ' of it off the frame' + (c.at ? ', at ' + c.at.map(Math.round) : ', behind the eye') + ')' });
    else if (c.covered > LIMITS.covered) out.push({ rule: 'covered', key: c.id, at: c, msg: c.id + ' is ' + pct(c.covered) + ' covered by something ' + (c.by * 100).toFixed(0) + ' cm nearer' });
    if (c.kind === 'click' && c.at && c.px * HIT < LIMITS.minR) out.push({ rule: 'small', key: c.id, at: c, msg: c.id + ' is ' + (c.px * HIT * 2).toFixed(0) + ' px across to click (24 is the least)' });
  }
  // One control given two places to press (a page and its bezel, a door each side) is all right if either is.
  const bad = new Set(out.map((f) => f.at)), fine = new Set(C.filter((c) => !bad.has(c)).map((c) => c.id));
  for (let i = out.length - 1; i >= 0; i--) { if (fine.has(out[i].key)) out.splice(i, 1); else delete out[i].at; }
  const clicks = C.filter((c) => c.kind === 'click' && c.at);
  for (let i = 0; i < clicks.length; i++) for (let j = i + 1; j < clicks.length; j++) {
    const a = clicks[i], b = clicks[j], d = Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]);
    if (a.id === b.id) continue;
    if (d < (a.px + b.px) * LIMITS.gap) out.push({ rule: 'overlap', key: a.id + '+' + b.id, msg: a.id + ' and ' + b.id + ' overlap (' + d.toFixed(0) + ' px apart, ' + (a.px + b.px).toFixed(0) + ' of radius)' });
  }
  for (const w of M.words) if (w.on > 0.5 && w.covered > LIMITS.label) out.push({ rule: 'label', key: w.str, msg: '"' + w.str + '" is ' + pct(w.covered) + ' covered' });
  return out;
}
