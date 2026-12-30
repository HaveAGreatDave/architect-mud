// THE FIVE DISPLAYS ON A SHIP'S HELM (docs/proposals/echelon-superyacht.md "The helm"): the echo sounder, the radar, the
// conning display, the chart and the engines. Pictures only. client/shared/helm-console.js says where each one is on the
// console, and panels/room-helm.js lays these on it as decals.
//
// ⚠ NOTHING ON THEM IS MADE UP. She's where client/shared/ship-motion.js has her, her orders are the ones in her knot,
// the coast is the map window this page was sent, the depth is client/shared/seabed.js's own, and the contacts are the
// server's. Which engines are running is the server's too (`plant`, plugins/yacht/index.js plantMsg). There's no fuel, no
// oil pressure and no engine hours, because nothing in the game keeps them.
//
// The engine control board below has three of these: MACHINERY, SHAFTS (the bridge's own engine display) and POWER.
//
// ⚠ A CANVAS IS PAINTED ONLY WHEN WHAT IT SAYS HAS CHANGED, and never more often than its own GAP. Each paint is a
// texture sent to the graphics card, and a figure on them wouldn't be read any faster.
import { SHIP, OUTLINE, turnTo } from '../../../shared/ship-motion.js';
import { SCREEN, SCREENS, bellName, notchOf, BELLS } from '../../../shared/helm-console.js';
import { ALL, MACHINES, GEN_KW } from '../../../shared/ship-plant.js';
import { shoreField, seabedDepth } from '../../../shared/seabed.js';
import { TILE_M, KT_MS } from '../../../shared/world-scale.js';

export const PX_W = 512, PX_H = Math.round(PX_W * SCREEN.h / SCREEN.w);
const W = PX_W, H = PX_H, RAD = Math.PI / 180;
const INK = '#e8f1f5', DIM = '#8fa3af', FAINT = '#33424c', BED = '#05090c', CYAN = '#6fd3f2', GREEN = '#7ee0a2', AMBER = '#ffc46b', RED = '#ff7a66', PORT = '#ff7a66', STBD = '#7ee0a2';
const CHART_WAIT_MS = 350;
const GAP = { depth: 500, radar: 500, conn: 200, chart: 500, engines: 200, plant: 200, load: 500 };
const FACE = '"Helm Chakra", "Segoe UI", sans-serif';
let asked = false, faces = 0;   // how many have arrived: what was painted before then is in the wrong one
function askFonts() {
  if (asked || typeof document === 'undefined' || typeof FontFace === 'undefined') return;
  asked = true;
  try { const f = new FontFace('Helm Chakra', `url(${new URL('../../../shared/fonts/chakra-petch.woff2', import.meta.url)})`, { weight: '300 700' }); document.fonts.add(f); f.load().then(() => { faces++; }).catch(() => {}); } catch { /* the fallback face does */ }
}
const mod = (a) => ((a % 360) + 360) % 360;
const three = (a) => String(Math.round(mod(a)) % 360).padStart(3, '0');
const knots = (p) => p.u / KT_MS;
const clock = (sec) => { const t = Math.max(0, Math.round(sec)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };

// ── what's under and around her ──
// One pixel a tile, made once for each map window: what's land, what's built on, and how deep the rest is.
// A window's cell covers [i, i+1) for the seabed, and a ship's place is the middle of a tile, hence the halves.
const CHARTS = new WeakMap();
const isSea = (c) => c.biome === 'water' && !c.bt;
const landAt = (map, gx, gy) => { const R = (map.length - 1) / 2; return (ix, iy) => { const c = map[iy - gy + R]?.[ix - gx + R]; return !!c && !isSea(c); }; };
const DEEP = [[0, 58, 92, 104], [2, 40, 74, 90], [4, 26, 56, 74], [8, 16, 40, 58], [20, 9, 26, 42], [60, 5, 16, 28]];
function deepColour(m) {
  let i = 0; while (i < DEEP.length - 2 && m > DEEP[i + 1][0]) i++;
  const a = DEEP[i], b = DEEP[i + 1], k = Math.max(0, Math.min(1, (m - a[0]) / (b[0] - a[0])));
  return [1, 2, 3].map((j) => Math.round(a[j] + (b[j] - a[j]) * k));
}
export function chartOf(map, gx, gy) {
  let C = CHARTS.get(map);
  if (C) return C;
  const n = map.length, R = (n - 1) / 2, isLand = landAt(map, gx, gy), x0 = gx - R, y0 = gy - R, field = shoreField(x0, y0, n, n, isLand);
  const pic = (fill) => { const c = document.createElement('canvas'); c.width = c.height = n; const g = c.getContext('2d'), d = g.createImageData(n, n); for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = fill(map[j]?.[i], i, j); if (!q) continue; const o = (j * n + i) * 4; d.data[o] = q[0]; d.data[o + 1] = q[1]; d.data[o + 2] = q[2]; d.data[o + 3] = q[3] ?? 255; } g.putImageData(d, 0, 0); return c; };
  C = {
    n, x0, y0,
    depth: (x, y) => (isLand(Math.floor(x + 0.5), Math.floor(y + 0.5)) ? 0 : seabedDepth(x + 0.5, y + 0.5, isLand, field.at(x + 0.5, y + 0.5))),
    sea: pic((c, i, j) => deepColour(c && !isSea(c) ? 0 : seabedDepth(x0 + i + 0.5, y0 + j + 0.5, isLand, field.at(x0 + i + 0.5, y0 + j + 0.5)))),
    land: pic((c) => (!c ? [20, 26, 30] : isSea(c) ? null : c.bt ? [92, 86, 70] : c.road ? [148, 140, 116] : [122, 116, 94])),
    // the radar only sees what stands up: a building is a hard echo, a shore a soft one
    echo: pic((c) => (!c || isSea(c) ? null : c.bt ? [255, 190, 92, 235] : [170, 118, 48, 120])),
  };
  CHARTS.set(map, C);
  return C;
}
/** Metres of water where her sounder is (under her middle), and how much of it is clear of her keel. */
export function soundings(chart, pose) {
  if (!chart || !pose) return null;
  const k = SHIP.mid / TILE_M, d = chart.depth(pose.x + Math.sin(pose.hdg * RAD) * k, pose.y - Math.cos(pose.hdg * RAD) * k);
  return { depth: d, clear: Math.max(0, d - SHIP.draught) };
}

// ── drawing ──
const font = (g, px, w = 600) => { g.font = `${w} ${px}px ${FACE}`; };
function say(g, s, x, y, px, col = INK, align = 'left', w = 600) { font(g, px, w); g.textAlign = align; g.textBaseline = 'middle'; g.fillStyle = col; g.fillText(s, x, y); }
const bed = (g) => { g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = BED; g.fillRect(0, 0, W, H); };
const path = (g, pts, shut = false) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); if (shut) g.closePath(); };
// her outline at this many pixels a metre, bow up, about her own middle
const HULL = (() => { const s = OUTLINE.filter(([a]) => a >= 0), p = OUTLINE.filter(([a]) => a <= 0); return [...s, ...p.slice().reverse()]; })();
function hull(g, x, y, turn, k, fill, line) {
  g.save(); g.translate(x, y); g.rotate(turn * RAD);
  path(g, HULL.map(([a, f]) => [a * k, -(f - SHIP.mid) * k]), true); g.fillStyle = fill; g.fill();
  if (line) { g.strokeStyle = line; g.lineWidth = 2; g.stroke(); }
  g.restore();
}
const middle = (p) => { const k = SHIP.mid / TILE_M; return [p.x + Math.sin(p.hdg * RAD) * k, p.y - Math.cos(p.hdg * RAD) * k]; };

// What she's been told, in as few words as there's room for
export function doing({ pose, orders: o, way }) {
  if (way?.stopping) return ['STOPPING', AMBER];
  if (way?.to) return [`COURSE LAID IN  ${clock(way.left || 0)}`, GREEN];
  if (way?.hands || (o && !Number.isFinite(o.hdg) && !o.course && !o.end && (o.port || o.stbd || o.thr))) return ['BY HAND', CYAN];
  if (o && Number.isFinite(o.hdg)) return [`AUTOPILOT  ${three(o.hdg)}°`, GREEN];
  return Math.abs(pose.u) > 0.15 ? ['RUNNING ON', AMBER] : ['LYING STILL', DIM];
}

const PAINT = {
  // ── ECHO SOUNDER: the water under her keel, and the bottom she's just been over ──
  depth(g, d) {
    const S = d.sound, log = d.log;
    if (!S) return;
    const shallow = S.clear < SHALLOW_M && Math.abs(d.pose.u) > 0.5, top = 118, deep = Math.max(8, ...log.map((q) => q)) * 1.15, y = (m) => top + 14 + (H - top - 24) * Math.min(1, m / deep);
    say(g, 'UNDER THE KEEL', 20, 26, 24, DIM);
    say(g, S.clear < 99.5 ? S.clear.toFixed(1) : String(Math.round(S.clear)), 18, 78, 82, shallow ? RED : INK, 'left', 700);
    font(g, 82, 700); const w = g.measureText(S.clear < 99.5 ? S.clear.toFixed(1) : String(Math.round(S.clear))).width;
    say(g, 'm', 26 + w, 92, 38, DIM);
    say(g, shallow ? 'SHALLOW' : 'WATER', W - 20, 26, 24, shallow ? RED : DIM, 'right'); say(g, S.depth.toFixed(1) + ' m', W - 20, 62, 38, INK, 'right');
    g.fillStyle = '#0a1a24'; g.fillRect(0, top, W, H - top);
    const n = 90, step = W / (n - 1), pts = [];
    for (let i = 0; i < log.length; i++) pts.push([W - (log.length - 1 - i) * step, y(log[i])]);
    if (pts.length > 1) {
      path(g, [[pts[0][0], H], ...pts, [W, H]], true); g.fillStyle = '#4a3a22'; g.fill();
      path(g, pts); g.strokeStyle = AMBER; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke();
    }
    g.strokeStyle = CYAN; g.lineWidth = 2; g.setLineDash([10, 8]); path(g, [[0, y(SHIP.draught)], [W, y(SHIP.draught)]]); g.stroke(); g.setLineDash([]);
    say(g, 'KEEL', 12, y(SHIP.draught) - 13, 20, CYAN);
  },
  // ── RADAR: her head up, what stands out of the water round her ──
  radar(g, d) {
    const cx = H / 2 + 6, cy = H / 2, R = H / 2 - 8, k = R / RANGE, [mx, my] = middle(d.pose), up = -d.pose.hdg;
    g.save(); g.beginPath(); g.arc(cx, cy, R, 0, 7); g.clip(); g.fillStyle = '#031016'; g.fillRect(0, 0, W, H);
    if (d.chart) { g.save(); g.translate(cx, cy); g.rotate(up * RAD); g.scale(k, k); g.imageSmoothingEnabled = true; g.drawImage(d.chart.echo, d.chart.x0 - 0.5 - mx, d.chart.y0 - 0.5 - my); g.restore(); }
    g.strokeStyle = '#1f5a68'; g.lineWidth = 1.5;
    for (const q of [1 / 3, 2 / 3, 1]) { g.beginPath(); g.arc(cx, cy, R * q - 1, 0, 7); g.stroke(); }
    // her head, and which way she's really going over the ground
    g.strokeStyle = INK; g.lineWidth = 2; path(g, [[cx, cy], [cx, cy - R]]); g.stroke();
    for (const c of d.contacts) {
      const dx = c.x - mx, dy = c.y - my, l = Math.hypot(dx, dy); if (l > RANGE || l < 0.8) continue;
      const a = Math.atan2(dx, -dy) + up * RAD, x = cx + Math.sin(a) * l * k, y = cy - Math.cos(a) * l * k;
      g.save(); g.translate(x, y); g.rotate((c.hdg + up) * RAD); path(g, [[0, -11], [7, 8], [-7, 8]], true);
      if (c.alt > 5) { g.strokeStyle = AMBER; g.lineWidth = 3; g.stroke(); } else { g.fillStyle = GREEN; g.fill(); }
      g.restore();
    }
    g.restore();
    hull(g, cx, cy, 0, k / TILE_M, INK);
    g.save(); g.translate(cx, cy); g.rotate(up * RAD); say(g, 'N', 0, -R + 14, 22, CYAN, 'center'); g.restore();
    const x = H + 26, near = nearest(d);
    say(g, 'RANGE', x, 26, 22, DIM); say(g, Math.round(RANGE * TILE_M / 10) * 10 + ' m', x, 56, 34);
    say(g, 'HEADING', x, 100, 22, DIM); say(g, three(d.pose.hdg) + '°', x, 130, 34);
    say(g, 'NEAREST', x, 174, 22, DIM);
    if (near) { say(g, near.m + ' m', x, 204, 34, near.m < 90 ? AMBER : INK); say(g, near.rel, x, 234, 22, DIM); } else say(g, 'CLEAR', x, 204, 34, GREEN);
    const f = d.contacts.length; say(g, f ? `${f} TRACKED` : 'NONE TRACKED', x, 274, 20, DIM);
  },
  // ── CONNING: which way her head is, how fast she's going, how fast she's turning, and what she's been told ──
  conn(g, d) {
    const p = d.pose, kn = knots(p), rot = p.r / RAD * 60, [words, col] = doing(d);
    say(g, 'HEADING', 20, 24, 22, DIM); say(g, three(p.hdg), 16, 78, 88, INK, 'left', 700); font(g, 88, 700); say(g, '°', 20 + g.measureText(three(p.hdg)).width, 56, 44, DIM);
    say(g, 'SPEED', W - 20, 24, 22, DIM, 'right');
    say(g, 'kn', W - 20, 96, 32, DIM, 'right'); say(g, Math.abs(kn).toFixed(1), W - 66, 78, 88, INK, 'right', 700);
    if (kn < -0.15) say(g, 'ASTERN', W / 2 + 6, 24, 22, AMBER, 'center');
    // the tape: 35 degrees either side of her head, and a bug on what the autopilot's holding
    const y0 = 128, th = 62, px = W / 70; g.fillStyle = '#0c1a22'; g.fillRect(0, y0, W, th);
    const from = Math.ceil((p.hdg - 36) / 5) * 5;
    for (let a = from; a <= p.hdg + 36; a += 5) {
      const x = W / 2 + (a - p.hdg) * px, big = a % 10 === 0;
      g.fillStyle = big ? INK : FAINT; g.fillRect(x - 1.5, y0, 3, big ? 16 : 10);
      if (a % 10 === 0) { const m = mod(a), nm = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[m]; say(g, nm || three(m), x, y0 + 38, nm ? 30 : 24, nm ? CYAN : INK, 'center'); }
    }
    const want = d.orders && Number.isFinite(d.orders.hdg) ? d.orders.hdg : null;
    if (want != null) { const x = W / 2 + Math.max(-35, Math.min(35, turnTo(p.hdg, want))) * px; path(g, [[x, y0 + th - 14], [x + 12, y0 + th], [x - 12, y0 + th]], true); g.fillStyle = GREEN; g.fill(); }
    path(g, [[W / 2, y0 + 13], [W / 2 + 10, y0 - 5], [W / 2 - 10, y0 - 5]], true); g.fillStyle = AMBER; g.fill();
    // rate of turn, degrees a minute, and the rudder: where it is and where it's been asked to be
    bar2(g, 216, 'TURN', rot / 120, Math.abs(rot) < 0.5 ? '0' : `${Math.abs(Math.round(rot))}°/min`, null);
    bar2(g, 250, 'RUDDER', p.rud / SHIP.rudderMax, `${Math.abs(Math.round(p.rud))}°`, d.orders && Number.isFinite(d.orders.rud) && !Number.isFinite(d.orders.hdg) && !d.orders.course ? d.orders.rud / SHIP.rudderMax : null);
    say(g, words, 20, 283, 24, col); if (d.wheel) say(g, d.wheel.toUpperCase().slice(0, 18), W - 20, 283, 20, DIM, 'right');
  },
  // ── CHART: north up, the depth of the water, her track, and the course she's been given ──
  chart(g, d) {
    const [mx, my] = middle(d.pose), k = W / CHART_W, cx = W / 2, cy = H / 2, at = (x, y) => [cx + (x - mx) * k, cy + (y - my) * k];
    if (d.chart) {
      const C = d.chart, x = cx + (C.x0 - 0.5 - mx) * k, y = cy + (C.y0 - 0.5 - my) * k, w = C.n * k;
      g.imageSmoothingEnabled = true; g.drawImage(C.sea, x, y, w, w); g.imageSmoothingEnabled = false; g.drawImage(C.land, x, y, w, w); g.imageSmoothingEnabled = true;
    }
    if (d.track.length > 1) { path(g, d.track.map(([x, y]) => at(x, y))); g.strokeStyle = '#a9c6d4'; g.lineWidth = 2; g.setLineDash([3, 6]); g.stroke(); g.setLineDash([]); }
    const c = d.way?.course;
    if (c?.length > 1) { path(g, c.map(([x, y]) => at(x, y))); g.strokeStyle = GREEN; g.lineWidth = 4; g.lineJoin = 'round'; g.stroke(); }
    if (d.way?.to) { const [x, y] = at(...(c?.[c.length - 1] || d.way.to)); g.strokeStyle = GREEN; g.lineWidth = 4; g.beginPath(); g.arc(x, y, 10, 0, 7); g.stroke(); }
    // where her head's pointing, a minute's run ahead at the speed she's doing
    const run = d.pose.u * 60 / TILE_M, h = d.pose.hdg * RAD, e = at(mx + Math.sin(h) * run, my - Math.cos(h) * run);
    if (Math.abs(run) > 1) { path(g, [[cx, cy], e]); g.strokeStyle = AMBER; g.lineWidth = 3; g.stroke(); }
    hull(g, cx, cy, d.pose.hdg, Math.max(k / TILE_M, 0.55), INK, '#05090c');
    const strip = (x, y, w, h2) => { g.fillStyle = 'rgba(4,9,13,0.78)'; g.fillRect(x, y, w, h2); };
    strip(0, 0, 176, 36); say(g, `${Math.round(mx)} · ${Math.round(my)}`, 12, 19, 25);
    if (d.way?.to) { strip(W - 170, 0, 170, 36); say(g, 'IN ' + clock(d.way.left || 0), W - 12, 19, 25, GREEN, 'right'); }
    // a scale, 200 metres long
    const l = 200 / TILE_M * k; strip(0, H - 34, l + 92, 34); g.fillStyle = INK; g.fillRect(12, H - 18, l, 4); g.fillRect(12, H - 24, 3, 16); g.fillRect(9 + l, H - 24, 3, 16); say(g, '200 m', l + 20, H - 17, 20);
    path(g, [[W - 22, H - 44], [W - 12, H - 14], [W - 22, H - 21], [W - 32, H - 14]], true); g.fillStyle = CYAN; g.fill(); say(g, 'N', W - 22, H - 56, 22, CYAN, 'center');
  },
  // ── ENGINES: each shaft, what's been rung and what it's doing, and the thruster ──
  engines(g, d) {
    const p = d.pose;
    [['port', 'PORT', W * 0.25], ['stbd', 'STBD', W * 0.75]].forEach(([id, name, x]) => {
      const n = p[id] || 0, r = 84, cy = 132, a0 = 135, a1 = 405, ang = (v) => (a0 + (a1 - a0) * v) * RAD, col = n < -0.01 ? RED : n > 0.01 ? GREEN : DIM;
      g.lineCap = 'butt'; g.lineWidth = 16; g.strokeStyle = '#13232c'; g.beginPath(); g.arc(x, cy, r, ang(0), ang(1)); g.stroke();
      if (Math.abs(n) > 0.004) { g.strokeStyle = col; g.beginPath(); g.arc(x, cy, r, ang(0), ang(Math.min(1, Math.abs(n)))); g.stroke(); }
      // the bells, as marks round it, and a bug on the one that's been rung
      g.strokeStyle = '#4d626e'; g.lineWidth = 3; for (const b of BELLS) { const q = ang(b.v); path(g, [[x + Math.cos(q) * (r + 10), cy + Math.sin(q) * (r + 10)], [x + Math.cos(q) * (r + 18), cy + Math.sin(q) * (r + 18)]]); g.stroke(); }
      const o = askedOf(d, id); if (o != null) { const q = ang(Math.min(1, Math.abs(o))), t = 0.09; path(g, [[x + Math.cos(q) * (r + 9), cy + Math.sin(q) * (r + 9)], [x + Math.cos(q - t) * (r + 27), cy + Math.sin(q - t) * (r + 27)], [x + Math.cos(q + t) * (r + 27), cy + Math.sin(q + t) * (r + 27)]], true); g.fillStyle = AMBER; g.fill(); }
      say(g, name, x, cy - 42, 24, DIM, 'center'); say(g, String(Math.round(Math.abs(n) * SHAFT_RPM / 5) * 5), x, cy + 4, 62, INK, 'center', 700); say(g, 'SHAFT RPM', x, cy + 44, 18, DIM, 'center');
      const M = machine(d, id), down = M && M.s !== 'ready' && M.s !== 'running';
      if (down) { const [said, c] = stateWords(M); say(g, said, x, cy + 86, said.length > 12 ? 22 : 26, c, 'center', 700); return; }
      const words = o == null ? (n < -0.01 ? 'ASTERN' : n > 0.01 ? 'AHEAD' : 'STOP') : bellName(o).toUpperCase();
      say(g, words, x, cy + 86, words.length > 14 ? 21 : 25, o != null && notchOf(o) < 0 || n < -0.01 ? RED : INK, 'center');
    });
    if (d.which === 'board') { const r = d.plant?.ringing?.length ? 'THE BRIDGE WANTS ENGINES' : askedOf(d, 'port') == null ? 'NO ORDER RUNG' : askedOf(d, 'port') === askedOf(d, 'stbd') ? `RUNG: ${bellName(askedOf(d, 'port')).toUpperCase()}` : 'RUNG: ONE EACH'; say(g, r, W / 2, 278, 24, d.plant?.ringing?.length ? AMBER : INK, 'center'); return; }
    bar2(g, 272, 'THRUSTER', d.orders?.thr || 0, Math.abs(d.orders?.thr || 0) > 0.02 ? Math.round(Math.abs(d.orders.thr) * 100) + '%' : 'OFF', null);
  },
};
// ── MACHINERY: the core in the middle and what it feeds, each with its lamp ──
PAINT.plant = (g, d) => {
  const cx = W / 2, cy = 150, at = { port: [92, 78], one: [92, 222], two: [W - 92, 222], stbd: [W - 92, 78] };
  for (const id of ALL) {
    const [x, y] = at[id], M = machine(d, id), [said, c] = stateWords(M), live = M && M.s !== 'cold' && M.s !== 'tripped', s = Math.sign(cx - x);
    g.strokeStyle = live ? CYAN : FAINT; g.lineWidth = live ? 7 : 4; path(g, [[cx - s * 34, cy + (y < cy ? -24 : 24)], [x + s * 110, cy + (y < cy ? -24 : 24)], [x + s * 110, y], [x + s * 84, y]]); g.stroke();
    g.strokeStyle = c; g.lineWidth = 3; g.strokeRect(x - 84, y - 48, 168, 96); g.fillStyle = '#0a151b'; g.fillRect(x - 82, y - 46, 164, 92);
    say(g, MACHINES[id].short, x, y - 24, 22, INK, 'center'); say(g, said, x, y + 16, said.length > 9 ? 25 : 30, c, 'center', 700);
  }
  g.fillStyle = '#0b2a36'; g.beginPath(); g.arc(cx, cy, 44, 0, 7); g.fill(); g.strokeStyle = CYAN; g.lineWidth = 5; g.stroke(); g.fillStyle = CYAN; g.beginPath(); g.arc(cx, cy, 17, 0, 7); g.fill();
  say(g, 'CORE', cx, cy + 64, 20, DIM, 'center');
};
// ── POWER: what's switched on aboard, against what the generators running can carry ──
PAINT.load = (g, d) => {
  const P = d.plant, up = P ? ['one', 'two'].filter((q) => ['ready', 'running'].includes(P.plant[q]?.s)).length : 0, can = up * GEN_KW, kw = P?.kw || 0, k = can ? Math.min(1, kw / can) : 0;
  say(g, 'LOAD', 20, 28, 24, DIM); say(g, String(kw), 18, 84, 84, up ? INK : DIM, 'left', 700); font(g, 84, 700); say(g, 'kW', 28 + g.measureText(String(kw)).width, 98, 36, DIM);
  say(g, up === 2 ? 'BOTH ON THE BOARD' : up ? 'ONE ON THE BOARD' : 'NONE RUNNING', W - 20, 28, 24, up === 2 ? GREEN : up ? AMBER : RED, 'right'); say(g, can ? `${can} kW` : 'NO POWER', W - 20, 84, 40, can ? INK : RED, 'right');
  g.fillStyle = '#13232c'; g.fillRect(20, 138, W - 40, 34); g.fillStyle = k > 0.85 ? RED : k > 0.6 ? AMBER : GREEN; g.fillRect(20, 138, (W - 40) * k, 34);
  g.fillStyle = FAINT; for (let i = 1; i < 4; i++) g.fillRect(20 + (W - 40) * i / 4 - 1, 134, 2, 42);
  ['one', 'two'].forEach((id, i) => { const [said, c] = stateWords(machine(d, id)), y = 214 + i * 48; say(g, MACHINES[id].short, 20, y, 26, INK); say(g, said, W - 20, y, 28, c, 'right', 700); });
};
// How a machine is by now: what the server last said, with the seconds run down since
function machine(d, id) { const m = d.plant?.plant?.[id]; return m ? { s: m.s, sec: m.s === 'warming' ? Math.max(0, Math.ceil(((m.left || 0) - ((d.now || 0) - (d.plant.at || 0))) / 1000)) : 0 } : null; }
function stateWords(m) { return !m ? ['NO READING', DIM] : m.s === 'warming' ? [`WARMING ${m.sec}`, AMBER] : m.s === 'ready' ? ['READY', CYAN] : m.s === 'running' ? ['RUNNING', GREEN] : m.s === 'tripped' ? ['TRIPPED', RED] : ['STOPPED', DIM]; }
const SHALLOW_M = 0.3;                                 // of water under her, with way on, and the sounder says so
const RANGE = 18, CHART_W = 58;   // tiles
export const SHAFT_RPM = 420;   // what her shafts turn at full ahead

export const askedOf = (d, id) => (d.orders && Number.isFinite(d.orders[id]) && !Number.isFinite(d.orders.hdg) && !d.orders.course && !d.orders.end ? d.orders[id] : null);

// a bar either way from the middle, port to the left: `v` -1 to 1, `mark` where it's been asked to be
function bar2(g, y, label, v, words, mark) {
  const x0 = 136, x1 = W - 128, m = (x0 + x1) / 2, h = (x1 - x0) / 2, q = Math.max(-1, Math.min(1, v || 0));
  say(g, label, 20, y, 20, DIM); g.fillStyle = '#13232c'; g.fillRect(x0, y - 8, x1 - x0, 16);
  g.fillStyle = q < 0 ? PORT : STBD; g.fillRect(Math.min(m, m + q * h), y - 8, Math.abs(q * h), 16);
  g.fillStyle = INK; g.fillRect(m - 1.5, y - 11, 3, 22);
  if (mark != null) { const x = m + Math.max(-1, Math.min(1, mark)) * h; path(g, [[x, y - 2], [x + 8, y - 15], [x - 8, y - 15]], true); g.fillStyle = AMBER; g.fill(); }
  say(g, words, W - 20, y, 21, INK, 'right');
}
// The nearest thing her radar can see, from her side: a contact or the shore
function nearest(d) {
  const p = d.pose, [mx, my] = middle(p); let best = null;
  const take = (x, y, r) => { const l = Math.hypot(x - mx, y - my) - r; if (!best || l < best.l) best = { l, x, y }; };
  for (const c of d.contacts) if (!(c.alt > 5) && Math.hypot(c.x - mx, c.y - my) > 0.8) take(c.x, c.y, 0);
  if (d.map?.length) {
    const R = (d.map.length - 1) / 2, ci = Math.round(mx - d.gx + R), cj = Math.round(my - d.gy + R);
    for (let j = Math.max(0, cj - RANGE); j <= Math.min(d.map.length - 1, cj + RANGE); j++) for (let i = Math.max(0, ci - RANGE); i <= Math.min(d.map.length - 1, ci + RANGE); i++) { const c = d.map[j]?.[i]; if (c && !isSea(c)) take(d.gx + i - R, d.gy + j - R, 0.5); }
  }
  if (!best || best.l > RANGE) return null;
  const rel = turnTo(p.hdg, Math.atan2(best.x - mx, -(best.y - my)) / RAD), a = Math.abs(rel), side = rel < 0 ? 'PORT' : 'STARBOARD';
  return { m: Math.max(0, Math.round(best.l * TILE_M / 5) * 5), rel: a < 20 ? 'AHEAD' : a > 160 ? 'ASTERN' : a > 70 && a < 110 ? `TO ${side}` : a < 90 ? `${side} BOW` : `${side} QUARTER` };
}

// WHAT EACH IS SHOWING, as one string: a canvas whose string hasn't changed isn't painted
const r1 = (x, k = 10) => Math.round((x || 0) * k), pos = (p, k) => `${r1(p.x, k)},${r1(p.y, k)}`;
const SAYS = {
  depth: (d) => `${d.sound ? r1(d.sound.clear) + '/' + r1(d.sound.depth) : '-'}|${d.logAt}|${Math.abs(d.pose.u) > 0.5}`,
  radar: (d) => `${pos(d.pose, 20)}|${r1(d.pose.hdg, 2)}|${d.mapN}|${d.contacts.map((c) => c.id + ':' + pos(c, 10) + ':' + c.hdg + ':' + (c.alt > 5)).join(';')}`,
  conn: (d) => `${r1(d.pose.hdg, 4)}|${r1(knots(d.pose))}|${Math.round(d.pose.r / RAD * 60)}|${r1(d.pose.rud, 1)}|${d.orders?.rud}|${doing(d)[0]}|${d.wheel}`,
  chart: (d) => `${pos(d.pose, 10)}|${Math.round(d.pose.hdg)}|${d.mapN}|${d.track.length}|${r1(d.pose.u, 4)}|${d.way?.to || ''}|${Math.round(d.way?.left || 0)}|${d.way?.course?.length || 0}`,
  engines: (d) => `${r1(d.pose.port, 84)}|${r1(d.pose.stbd, 84)}|${askedOf(d, 'port')}|${askedOf(d, 'stbd')}|${r1(d.orders?.thr, 20)}|${plantSays(d)}`,
  plant: (d) => plantSays(d),
  load: (d) => `${plantSays(d)}|${d.plant?.kw}`,
};
function plantSays(d) { return d.plant ? ALL.map((id) => { const m = machine(d, id); return m ? m.s + m.sec : '-'; }).join() + '|' + (d.plant.ringing?.length || 0) : '-'; }

// The five of them. `tick(now, d)` paints what's changed and answers which: `d` is { pose, orders, way, dead, wheel,
// contacts, map, gx, gy }.
export function createHelmScreens(which = SCREENS, make = () => document.createElement('canvas')) {
  askFonts();
  const scr = which.map((S) => { const c = make(); c.width = W; c.height = H; return { id: S.id, c, g: c.getContext('2d'), sig: null, at: -1e9 }; });
  const log = [], track = []; let logAt = 0, logLast = -1e9, trackLast = -1e9, maps = 0, lastMap = null, chart = null, mapAt = 0;
  return {
    canvases: Object.fromEntries(scr.map((s) => [s.id, s.c])),
    tick(now, d) {
      const moving = Math.abs(d.pose.u) > 0.1 || Math.abs(d.pose.v) > 0.1;
      // ⚠ A NEW WINDOW'S CHART IS MADE A MOMENT AFTER IT COMES. It's a few milliseconds' work, and the frame a window
      // arrives in has the city to build already. The old chart is in the world's own tiles, so it's right till then
      if (d.map !== lastMap) { lastMap = d.map; mapAt = now; }
      if (d.map?.length && (!chart || (mapAt && now - mapAt > CHART_WAIT_MS))) { mapAt = 0; chart = chartOf(d.map, d.gx, d.gy); maps++; }
      const sound = soundings(chart, d.pose);
      // the paper only runs while she's moving, and starts full of what's under her
      if (sound && !log.length) for (let i = 0; i < 90; i++) log.push(sound.depth);
      if (sound && moving && now - logLast > 1000) { logLast = now; logAt++; log.push(sound.depth); if (log.length > 90) log.shift(); }
      if (moving && now - trackLast > 3000) { trackLast = now; track.push(middle(d.pose)); if (track.length > 240) track.shift(); }
      const D = { ...d, now, which: which.some((S) => S.id === 'plant') ? 'board' : 'helm', chart, sound, log, logAt, track, mapN: maps, contacts: d.contacts || [] }, out = [];
      for (const s of scr) {
        if (now - s.at < GAP[s.id]) continue;
        // an EMP takes everything with a computer in it; what's left is the glass
        const sig = d.dead ? 'dead' : faces + '|' + SAYS[s.id](D);
        if (sig === s.sig) continue;
        s.sig = sig; s.at = now; bed(s.g);
        if (!d.dead) PAINT[s.id](s.g, D);
        out.push(s.id);
      }
      return out;
    },
  };
}
