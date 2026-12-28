// ROOM · WHAT'S ON THE FLOOR. The zone's stains (server/engine/bodily.js `stainZone`, sent on `room_view` as `mess`
// and again as `room_mess`: [{ t, n }]) as patches painted flat on the floor of the room you're walking, for any room.
// The server only says how many there are of each kind. Where a patch is and how it looks come from the room, its kind
// and its number, so it's in the same place for everybody and it's always the newest of a kind that goes first.
//
// ⚠ ON FLOOR YOU CAN GET TO. The insides of shut cells and the gaps behind furniture are floor too, so the patches go on
// the biggest stretch of open floor that joins up (crowdFloor's grid, walked out from each cell).
import { crowdFloor, crowdSeed } from '../../../shared/room-layout.js';
import { puddleEdge } from './gl/puddle.js';

const PX = 260, EACH = 5;   // pixels to the metre, and the most of one kind that's drawn
function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }

// ── where ──
const open = new WeakMap();   // a layout -> the cells of its biggest stretch of floor
export function openFloor(L) {
  let best = open.get(L);
  if (best) return best;
  const cells = crowdFloor(L);
  let step = Infinity;
  for (let i = 1; i < cells.length; i++) for (const a of [0, 1]) { const d = Math.abs(cells[i][a] - cells[i - 1][a]); if (d > 1e-6 && d < step) step = d; }
  const key = (u, v) => `${Math.round(u / step)},${Math.round(v / step)}`, left = new Map(cells.map((c) => [key(c[0], c[1]), c]));
  best = [];
  while (left.size) {
    const [k0, c0] = left.entries().next().value, run = [c0], q = [c0];
    left.delete(k0);
    while (q.length) {
      const [u, v] = q.pop();
      for (const [du, dv] of [[step, 0], [-step, 0], [0, step], [0, -step]]) {
        const k = key(u + du, v + dv), c = left.get(k);
        if (c) { left.delete(k); run.push(c); q.push(c); }
      }
    }
    if (run.length > best.length) best = run;
  }
  open.set(L, best);
  return best;
}
// The nth patch of a kind: of a few cells its seed picks, the one furthest from the ones before it.
function spots(cells, zone, t, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    let best = null, top = -1;
    for (let j = 0; j < 6; j++) {
      const c = cells[crowdSeed(`${zone}:${t}:${i}:${j}`) % cells.length];
      const d = out.length ? Math.min(...out.map((o) => Math.hypot(o[0] - c[0], o[1] - c[1]))) : 1;
      if (d > top) { top = d; best = c; }
    }
    out.push(best);
  }
  return out;
}

// ── what ──
// A closed, uneven outline about the middle, as somebody's spill settles.
function pool(g, R, cx, cy, rx, ry, rough = 0.22) {
  const n = 13, pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2, k = 1 - rough + R() * rough * 1.6; return [cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]; });
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  g.beginPath(); g.moveTo(...mid(pts[n - 1], pts[0]));
  for (let i = 0; i < n; i++) g.quadraticCurveTo(...pts[i], ...mid(pts[i], pts[(i + 1) % n]));
  g.closePath();
}
// Drops thrown out from a spill, smaller the further they went.
function drops(g, R, W, H, n, col) {
  g.fillStyle = col;
  for (let i = 0; i < n; i++) {
    const a = R() * Math.PI * 2, d = 0.3 + R() * 0.19, r = W * (0.004 + (0.5 - d) * 0.07 * R() + 0.004);
    g.beginPath(); g.ellipse(W / 2 + Math.cos(a) * d * W, H / 2 + Math.sin(a) * d * H, r * (1 + R()), r, a, 0, Math.PI * 2); g.fill();
  }
}
// One boot, toe up, its middle at the origin, `l` long: a sole and a heel with the tread cut out of them.
function boot(g, R, l, a, side) {
  const w = l * 0.36, ink = `rgba(74,58,40,${a})`;
  g.fillStyle = ink;
  g.beginPath(); g.ellipse(side * w * 0.06, -l * 0.2, w * 0.5, l * 0.29, side * 0.07, 0, Math.PI * 2); g.fill();
  g.beginPath(); g.ellipse(0, l * 0.36, w * 0.38, l * 0.14, 0, 0, Math.PI * 2); g.fill();
  g.globalCompositeOperation = 'destination-out'; g.lineWidth = l * 0.022; g.strokeStyle = 'rgba(0,0,0,0.75)';
  for (let y = -0.42; y < 0.06; y += 0.075) { g.beginPath(); g.moveTo(-w * 0.55, l * y); g.lineTo(0, l * (y + 0.035)); g.lineTo(w * 0.55, l * y); g.stroke(); }
  for (const y of [0.3, 0.38]) { g.beginPath(); g.moveTo(-w * 0.4, l * y); g.lineTo(w * 0.4, l * y); g.stroke(); }
  // where the mud didn't take
  for (let i = 0; i < 7; i++) { g.fillStyle = `rgba(0,0,0,${0.25 + R() * 0.5})`; g.beginPath(); g.arc((R() - 0.5) * w, (R() - 0.5) * l, l * (0.012 + R() * 0.03), 0, Math.PI * 2); g.fill(); }
  g.globalCompositeOperation = 'source-over';
}
// Each kind: its size on the floor in metres, and its paint.
const KINDS = {
  dirt: { w: 0.95, h: 1.55, paint(g, R, W, H) {
    // four or five steps of somebody walking through, fainter as the mud wears off, and the grit that fell off them
    const n = 4 + Math.floor(R() * 2), l = 0.3 * PX, away = R() < 0.5;
    for (let i = 0; i < n; i++) {
      const side = i % 2 ? 1 : -1, k = away ? n - 1 - i : i;
      g.save(); g.translate(W / 2 + side * 0.13 * PX + (R() - 0.5) * 8, H - (0.16 + i * (H / PX - 0.34) / (n - 1)) * PX); g.rotate(side * 0.1 + (R() - 0.5) * 0.12);
      boot(g, R, l, 0.82 - k * 0.13, side); g.restore();
    }
    for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(${58 + R() * 30 | 0},${46 + R() * 22 | 0},${32 + R() * 16 | 0},${0.35 + R() * 0.5})`; g.beginPath(); g.arc(W / 2 + (R() + R() - 1) * W * 0.46, R() * H, 0.6 + R() * 2.1, 0, Math.PI * 2); g.fill(); }
  } },
  blood: { w: 0.85, h: 0.85, paint(g, R, W, H) {
    drops(g, R, W, H, 26, 'rgba(92,10,10,0.88)');
    pool(g, R, W / 2, H / 2, W * 0.25, H * 0.21, 0.3); g.fillStyle = 'rgba(98,12,12,0.94)'; g.fill();
    g.strokeStyle = 'rgba(52,4,6,0.75)'; g.lineWidth = 4; g.stroke();
    pool(g, R, W * 0.49, H * 0.49, W * 0.15, H * 0.11, 0.3); g.fillStyle = 'rgba(66,4,8,0.75)'; g.fill();
    g.strokeStyle = 'rgba(214,120,110,0.4)'; g.lineWidth = 2.5; g.beginPath(); g.ellipse(W * 0.45, H * 0.43, W * 0.1, H * 0.05, -0.4, 3.4, 5.2); g.stroke();
  } },
  vomit: { w: 0.8, h: 0.8, paint(g, R, W, H) {
    drops(g, R, W, H, 18, 'rgba(158,134,66,0.8)');
    pool(g, R, W / 2, H / 2, W * 0.31, H * 0.25, 0.34); g.fillStyle = 'rgba(166,140,72,0.88)'; g.fill();
    g.strokeStyle = 'rgba(104,82,36,0.6)'; g.lineWidth = 3; g.stroke();
    for (let i = 0; i < 34; i++) { const a = R() * Math.PI * 2, d = Math.sqrt(R()) * 0.22; g.fillStyle = ['rgba(206,178,112,0.9)', 'rgba(120,92,44,0.85)', 'rgba(178,96,52,0.8)'][Math.floor(R() * 3)]; g.beginPath(); g.ellipse(W / 2 + Math.cos(a) * d * W, H / 2 + Math.sin(a) * d * H * 0.8, 2 + R() * 5, 1.5 + R() * 3, R() * 3, 0, Math.PI * 2); g.fill(); }
  } },
  urine: { w: 0.95, h: 0.95, paint(g, R, W, H) {
    pool(g, R, W / 2, H / 2, W * 0.34, H * 0.27, 0.32); g.fillStyle = 'rgba(176,158,72,0.4)'; g.fill();
    g.strokeStyle = 'rgba(122,106,40,0.5)'; g.lineWidth = 3; g.stroke();
    g.strokeStyle = 'rgba(255,252,226,0.45)'; g.lineWidth = 3; g.beginPath(); g.ellipse(W * 0.44, H * 0.42, W * 0.16, H * 0.08, -0.4, 3.3, 5.4); g.stroke();
  } },
  feces: { w: 0.42, h: 0.42, paint(g, R, W, H) {
    pool(g, R, W / 2, H / 2, W * 0.33, H * 0.2, 0.36); g.fillStyle = 'rgba(70,46,26,0.6)'; g.fill();
    for (let i = 0; i < 4; i++) { g.fillStyle = i ? 'rgba(84,54,30,0.95)' : 'rgba(58,36,20,0.95)'; g.beginPath(); g.ellipse(W * (0.36 + i * 0.09), H * (0.46 + (R() - 0.5) * 0.12), W * 0.085, H * 0.07, R(), 0, Math.PI * 2); g.fill(); }
  } },
};
const ANY = { w: 0.8, h: 0.8, paint(g, R, W, H) { pool(g, R, W / 2, H / 2, W * 0.3, H * 0.26, 0.3); g.fillStyle = 'rgba(60,56,48,0.5)'; g.fill(); drops(g, R, W, H, 14, 'rgba(60,56,48,0.5)'); } };

const painted = new Map();   // kind and seed -> canvas
function picture(t, seed) {
  const key = `${t}:${seed}`;
  let c = painted.get(key);
  if (c) return c;
  const K = KINDS[t] || ANY;
  c = document.createElement('canvas'); c.width = Math.round(K.w * PX); c.height = Math.round(K.h * PX);
  K.paint(c.getContext('2d', { willReadFrequently: true }), rng(seed + 1), c.width, c.height);
  painted.set(key, c);
  if (painted.size > 40) painted.delete(painted.keys().next().value);
  return c;
}

// ── standing water ──
// Part of the room, not of its mess: `decor.puddles`, where the row says. The floor shows through, darker, with the
// damp gone further than the water. ⚠ Laid as a see-through page (`holo`, blended) and not as paint, which is cut out
// by its alpha: half-clear paint comes out as dots. A page is lit by nothing, so this is only ever the dark of the
// water; what shines on it is the sheet of glass over it (gl/room-decor.js puddles).
const WATER_PX = 190, ROOM = 1.75;   // pixels to the metre, and how much bigger than the water its picture is
const sizeOf = (c) => (Array.isArray(c.r) ? c.r : [c.r || 0.4, c.r || 0.4]);
function water(c) {
  const [ru, rv] = sizeOf(c), key = `water:${ru},${rv},${c.seed || 7}`;
  let cv = painted.get(key);
  if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = Math.round(ru * 2 * ROOM * WATER_PX); cv.height = Math.round(rv * 2 * ROOM * WATER_PX);
  const g = cv.getContext('2d', { willReadFrequently: true }), R = rng((c.seed || 7) + 5), mid = [cv.width / 2, cv.height / 2];
  const line = (k) => { const e = puddleEdge(c, k); g.beginPath(); e.forEach(([x, y], i) => (i ? g.lineTo(mid[0] + x * WATER_PX, mid[1] + y * WATER_PX) : g.moveTo(mid[0] + x * WATER_PX, mid[1] + y * WATER_PX))); g.closePath(); };
  // in thin coats, each a little smaller, so neither edge is a line: the damp, then the water, then where it's deepest
  for (let i = 0; i < 9; i++) { line(1.22 - i * 0.022); g.fillStyle = 'rgba(14,15,13,0.012)'; g.fill(); }
  for (let i = 0; i < 5; i++) { line(1.012 - i * 0.008); g.fillStyle = 'rgba(9,14,15,0.055)'; g.fill(); }
  for (let i = 0; i < 9; i++) { line(0.88 - i * 0.06); g.fillStyle = 'rgba(6,10,12,0.018)'; g.fill(); }
  // drops that never joined it
  for (let i = 0; i < 9; i++) {
    const a = R() * Math.PI * 2, d = 1.16 + R() * 0.3, r = (0.006 + R() * 0.016) * WATER_PX, x = mid[0] + Math.cos(a) * ru * d * WATER_PX, y = mid[1] + Math.sin(a) * rv * d * WATER_PX;
    g.fillStyle = 'rgba(9,14,15,0.26)'; g.beginPath(); g.ellipse(x, y, r * (1 + R() * 0.7), r, a, 0, Math.PI * 2); g.fill();
  }
  painted.set(key, cv);
  return cv;
}
/** Where a room's standing water lies: each is a piece of its own (plugins/roomstage/decor-pieces.js), or in the spec. */
export function waterOf(L) {
  const out = [];
  for (const p of L.placed || []) if (p.form === 'decor' && p.decor?.key === 'puddles' && p.decor.entry) out.push({ ...p.decor.entry, at: [p.u, p.v] });
  for (const c of L.spec?.decor?.puddles || []) if (Array.isArray(c?.at) && c.at.every(Number.isFinite)) out.push(c);
  return out;
}
/** That water as decals, under the room's mess. */
export function puddleDecals(L, zone, list) {
  return list.map((c, i) => {
    const [ru, rv] = sizeOf(c), [u, v] = c.at, hw = ru * ROOM, hh = rv * ROOM;
    const P = (x, z) => L.world(u + x, v + z, (L.baseAt ? L.baseAt(u, v) || 0 : 0) + 0.0025 + i * 0.0002);
    return { key: `water:${zone}:${i}`, src: water(c), quad: [P(-hw, -hh), P(hw, -hh), P(hw, hh), P(-hw, hh)], n: [0, 1, 0], holo: 1, fresh: true };
  });
}

/** The room's mess as decals. Call it when the list or the layout changes, never every frame. */
export function messDecals(L, zone, mess) {
  const cells = mess?.length ? openFloor(L) : [];
  if (!cells.length) return [];
  const [u0, u1, v0, v1] = L.bounds, out = [];
  for (const { t, n } of [...mess].sort((a, b) => (a.t < b.t ? -1 : 1))) {
    const K = KINDS[t] || ANY;
    spots(cells, zone, t, Math.min(n, EACH)).forEach(([u, v], i) => {
      const seed = crowdSeed(`${zone}:${t}:${i}`), k = 0.88 + (seed % 25) / 100;
      const a = ((seed >>> 8) % 628) / 100, ca = Math.cos(a), sa = Math.sin(a), hw = (K.w * k) / 2, hh = (K.h * k) / 2;
      // kept on the room's own floor however it's turned
      const eu = Math.abs(ca) * hw + Math.abs(sa) * hh, ev = Math.abs(sa) * hw + Math.abs(ca) * hh;
      const cu = Math.max(u0 + eu, Math.min(u1 - eu, u)), cv = Math.max(v0 + ev, Math.min(v1 - ev, v));
      const y = (L.baseAt ? L.baseAt(cu, cv) || 0 : 0) + 0.005 + out.length * 0.0005;
      const P = (x, z) => L.world(cu + x * ca - z * sa, cv + x * sa + z * ca, y);
      out.push({ key: `mess:${zone}:${t}:${i}`, src: picture(t, seed % 9973), quad: [P(hw, hh), P(-hw, hh), P(-hw, -hh), P(hw, -hh)], n: [0, 1, 0], soft: true, fresh: true });
    });
  }
  return out;
}
