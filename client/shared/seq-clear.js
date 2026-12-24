// WHERE A SEQUENCE'S GRAPHICS GO, so they never cover the people in the picture. The camera makes the
// room (shotCamera's `clear`, sequence.js): whoever's in shot is framed to one side of a panel, or above a
// band. This measures what's left. Everybody on the set is projected through the shot's own camera at
// five points of its move, and each region is what lies clear of all of them, the caption and the edges.
//
// A panel takes its region from here and nothing else, so it's clear by construction, at any shape of screen,
// and scripts/shapes/sequence.mjs measures it again over simulated games.
//
// Fractions of the picture, x to the right and y down. Pure: no DOM, no GL.

import { shotCamera, roleMark, eyeHeight, BODY, NAME_H, GFX, sideOf } from './sequence.js';

export const GAP = 0.018, EDGE = 0.028;

// A point of the set (u, height, v) through a camera: [x, y], or null behind it. The sums are
// room-renderer.js's roomMatrices: yaw 0 looks along +v, and +u is on the picture's left.
export function project(cam, aspect, p) {
  const { yaw: y, pitch: q } = cam, f = [Math.sin(y) * Math.cos(q), Math.sin(q), Math.cos(y) * Math.cos(q)];
  const rl = Math.hypot(f[2], f[0]) || 1, r = [-f[2] / rl, 0, f[0] / rl], u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  const d = [p[0] - cam.eye[0], p[1] - cam.eye[1], p[2] - cam.eye[2]], dot = (a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2];
  const z = dot(f);
  if (z < 0.05) return null;
  const t = Math.tan(cam.fov * Math.PI / 360);
  return [0.5 + dot(r) / z / t / aspect / 2, 0.5 - dot(u) / z / t / 2];
}

// Somebody's box in the picture: head, shoulders and body down to the desk, and their hands on it.
export function personBox(set, seq, role, cam, aspect) {
  const m = roleMark(set, seq, role);
  if (!m) return null;
  const sit = (m.pose || 'sit') === 'sit', e = eyeHeight(m.pose || 'sit') + (+m.lift || 0), a = (m.yaw ?? 180) * Math.PI / 180, f = [Math.sin(a), Math.cos(a)], s = [f[1], -f[0]];
  const at = (side, fwd, h) => [m.at[0] + s[0] * side + f[0] * fwd, h, m.at[1] + s[1] * side + f[1] * fwd];
  const down = e - (sit ? BODY.sit : BODY.stand), pts = [];
  for (const k of [-1, 1]) pts.push(at(k * 0.13, 0, e + BODY.up), at(k * BODY.half, 0, e - 0.24), at(k * BODY.half, 0, down), ...(sit ? [at(k * 0.24, 0.4, down + 0.02)] : []));
  let b = null;
  for (const p of pts) {
    const q = project(cam, aspect, p);
    if (!q) return null;
    b = b ? { x0: Math.min(b.x0, q[0]), y0: Math.min(b.y0, q[1]), x1: Math.max(b.x1, q[0]), y1: Math.max(b.y1, q[1]) } : { x0: q[0], y0: q[1], x1: q[0], y1: q[1] };
  }
  return b;
}

// Everybody in the picture through a beat: role → box, over the whole of its move.
export function peopleIn(set, seq, it, { aspect = 1.6, foot = 0 } = {}) {
  const out = {}, clear = { ...(it.clear || {}), foot };
  for (const k of [0, 0.25, 0.5, 0.75, 1]) {
    const cam = shotCamera(set, seq, it.beat.shot, k, k * it.dur, aspect, clear);
    for (const role of Object.keys(seq.roles || {})) {
      const b = personBox(set, seq, role, cam, aspect);
      if (!b || b.x1 < 0 || b.x0 > 1 || b.y1 < 0 || b.y0 > 1) continue;
      const o = out[role];
      out[role] = o ? { x0: Math.min(o.x0, b.x0), y0: Math.min(o.y0, b.y0), x1: Math.max(o.x1, b.x1), y1: Math.max(o.y1, b.y1) } : b;
    }
  }
  return out;
}

const box = (x0, y0, x1, y1) => ({ x: x0, y: y0, w: Math.max(0, x1 - x0), h: Math.max(0, y1 - y0) });
// The free regions of a beat's picture: { left, right, low, top, name }, each { x, y, w, h }.
export function regionsOf(set, seq, it, { aspect = 1.6, foot = 0 } = {}) {
  const people = peopleIn(set, seq, it, { aspect, foot }), all = Object.values(people);
  const on = [].concat(it.beat.shot?.on || []).map((r) => people[r]).filter(Boolean), sub = on.length ? on : all;
  const l = EDGE, r = 1 - EDGE, t = EDGE * 1.2, b = 1 - foot - EDGE * 1.2;
  if (!sub.length) return { left: box(l, t, 0.48, b), right: box(0.52, t, r, b), low: box(l, 0.66, r, b), top: box(l, t, r, t + 0.14), name: box(l, b - NAME_H, 0.6, b) };
  const x0 = Math.min(...sub.map((p) => p.x0)), x1 = Math.max(...sub.map((p) => p.x1)), others = all.filter((p) => !sub.includes(p));
  // somebody else at the edge of the frame keeps their side of it
  const right = Math.min(r, ...others.filter((p) => p.x0 > x1 - 0.02).map((p) => p.x0 - GAP)), left = Math.max(l, ...others.filter((p) => p.x1 < x0 + 0.02).map((p) => p.x1 + GAP));
  const y0 = Math.min(...all.map((p) => p.y0)), y1 = Math.max(...all.map((p) => p.y1));
  const low = y1 + GAP, nameTop = Math.max(...sub.map((p) => p.y1)) + GAP;
  const side = it.clear?.side, c = (x0 + x1) / 2;
  return {
    left: box(left, t, x0 - GAP, b), right: box(x1 + GAP, t, right, b),
    low: box(l, low, r, b), top: box(l, t, r, y0 - GAP),
    name: box(side === 'left' ? Math.min(x0, 0.5) : l, Math.min(Math.max(nameTop, b - NAME_H), b), side === 'right' ? Math.max(x1, c) : r, b),
  };
}

// Which region a graphic takes.
export const regionOf = (g) => { const room = GFX[g?.kind]?.room; return room === 'side' ? sideOf(g) : room || ''; };
// The one place a graphic keeps for as long as it's up: what's free in every beat it runs through, so it
// doesn't shift when the picture cuts from one person to the other. `e` is an entry of graphicsOf(tl).
export function placeOf(set, seq, tl, e, { aspect = 1.6, foot = 0 } = {}) {
  const key = regionOf(e.g);
  if (!key) return null;
  let r = null;
  for (let n = tl.indexOf(e.first), z = tl.indexOf(e.last); n >= 0 && n <= z; n++) {
    if (e.g.for && tl[n].t0 - e.first.t0 >= (e.g.at || 0) + e.g.for) break;
    const b = regionsOf(set, seq, tl[n], { aspect, foot })[key];
    if (!r) { r = { ...b }; continue; }
    const x1 = Math.min(r.x + r.w, b.x + b.w), y1 = Math.min(r.y + r.h, b.y + b.h);
    r.x = Math.max(r.x, b.x); r.y = Math.max(r.y, b.y); r.w = Math.max(0, x1 - r.x); r.h = Math.max(0, y1 - r.y);
  }
  return r;
}
