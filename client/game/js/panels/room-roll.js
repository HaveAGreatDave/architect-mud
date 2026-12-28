// ROOM · WHAT'S CHALKED ON A SLATE. A slate on a wall (gl/room-cells.js 'slate') shows whatever roll the server puts on
// it (`room.boards`, `{ roll: { head, rows: [{ cell, name, charge, left }] } }`), chalked up by hand on one canvas and laid over the
// slate as a decal. The minutes count down on it, so the words are never in the room's mesh: a new roll repaints the
// canvas and nothing else is built again.
//
// ⚠ NOTHING HERE KNOWS WHOSE ROLL IT IS. The headings come with it (`head`: the title, then the four columns).
import { facing } from '../../../shared/room-layout.js';
import { slateFace } from './gl/room-cells.js';
import { loadFont } from './room-marks.js';

const HAND = 'Rainbow 2000', PX = 620, MOST = 8;   // the writing, its pixels to the metre, and the most lines there's room for
const CHALK = '232,234,226', SLATE = '#2c3134';   // (SLATE is the piece's own, gl/room-cells.js)
const HEADS = ['', '', '', '', ''];

function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
const seedOf = (t) => { let h = 2166136261; for (const c of String(t)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };

// A line of chalk, no wider than `most`: set smaller to fit and cut short past that, each word a hair off the level.
function chalk(g, text, x, y, size, most, a = 0.92, align = 'left') {
  let t = String(text ?? ''), s = size;
  const set = () => { g.font = `${Math.round(s)}px "${HAND}", "Segoe Print", cursive`; return g.measureText(t).width; };
  let w = set();
  if (w > most) { s = Math.max(size * 0.72, size * most / w); w = set(); }
  while (w > most && t.length > 2) { t = `${t.replace(/…$/, '').slice(0, -1).trimEnd()}…`; w = set(); }
  const r = rng(seedOf(t) + Math.round(y));
  g.save();
  g.translate(align === 'right' ? x - w : x, y); g.rotate((r() - 0.5) * 0.014);
  g.fillStyle = `rgba(${CHALK},${a})`; g.fillText(t, 0, 0);
  g.restore();
}

/** The slate's face with `roll` on it. `head` is [title, cell, name, charge, left]. */
export function paintRoll(c, roll, head = HEADS) {
  const g = c.getContext('2d', { willReadFrequently: true }), W = c.width, H = c.height, r = rng(77);
  // ⚠ the slate goes on the canvas too: a decal is cut out by its alpha and never blended, so chalk laid on nothing
  // came out with ragged edges, and the faintest smear as a solid white bar
  g.fillStyle = SLATE; g.fillRect(0, 0, W, H);
  // what a sleeve leaves: pale smears where a hundred names have been rubbed out
  for (let i = 0; i < 16; i++) {
    const x = r() * W, y = r() * H, w = W * (0.08 + r() * 0.2), h = H * (0.03 + r() * 0.05), q = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    q.addColorStop(0, `rgba(${CHALK},${0.05 + r() * 0.05})`); q.addColorStop(1, `rgba(${CHALK},0)`);
    g.save(); g.translate(x, y); g.rotate((r() - 0.5) * 0.5); g.scale(w, h); g.fillStyle = q; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); g.restore();
  }
  g.textBaseline = 'alphabetic';
  const m = W * 0.035, top = H * 0.135, line = (H - top - H * 0.13) / MOST, size = line * 0.72;
  const cols = [m, W * 0.115, W * 0.43, W - m], room = [W * 0.07, W * 0.3, W * 0.37, W * 0.17];
  chalk(g, head[0], m, top * 0.72, top * 0.62, W * 0.6);
  // the rule under the heading, drawn against the edge of something not quite straight
  g.strokeStyle = `rgba(${CHALK},0.6)`; g.lineWidth = Math.max(1.5, H * 0.005); g.lineCap = 'round';
  g.beginPath(); g.moveTo(m, top); g.lineTo(W * 0.5, top + H * 0.006); g.lineTo(W - m, top - H * 0.003); g.stroke();
  const hy = top + line * 0.62;
  head.slice(1).forEach((t, i) => chalk(g, t, cols[i], hy, size * 0.62, room[i], 0.55, i === 3 ? 'right' : 'left'));
  const over = roll.length > MOST, shown = over ? roll.slice(0, MOST - 1) : roll;
  shown.forEach((p, i) => {
    const y = hy + line * (i + 0.95);
    [p.cell, p.name, p.charge, p.left].forEach((t, k) => chalk(g, t, cols[k], y, size, room[k], 0.92, k === 3 ? 'right' : 'left'));
  });
  if (over) chalk(g, `+ ${roll.length - shown.length}`, cols[1], hy + line * (MOST - 0.05), size, room[1], 0.7);
}

const kept = new WeakMap();   // a layout -> Map(piece id -> { decal, sig })
let ready = false, asked = false;
/** The room's slates as decals. Cheap every frame: a canvas is painted only when what's on it changes. */
export function rollDecals(L, pieces) {
  const slates = (L?.placed || []).filter((p) => p.form === 'slate');
  if (!slates.length) return null;
  if (!asked) { asked = true; loadFont(HAND).then(() => { ready = true; }); }
  if (!ready) return null;
  let mine = kept.get(L);
  if (!mine) kept.set(L, (mine = new Map()));
  const out = [];
  for (const p of slates) {
    const roll = (pieces || []).find((x) => x.id === p.id)?.board?.roll;
    if (!Array.isArray(roll?.rows)) continue;
    let d = mine.get(p.id);
    if (!d) {
      const f = slateFace(p), [fu, fv] = facing(p.turn), ru = -fv, rv = fu;
      const at = (x, y) => L.world(p.u + ru * x + fu * f.z, p.v + rv * x + fv * f.z, y + (p.y0 || 0)), o = L.world(p.u, p.v, 0), n = L.world(p.u + fu, p.v + fv, 0);
      const c = document.createElement('canvas'); c.width = Math.round(2 * f.x * PX); c.height = Math.round((f.y1 - f.y0) * PX);
      d = { key: `roll:${p.id}`, src: c, n: [n[0] - o[0], n[1] - o[1], n[2] - o[2]], quad: [at(f.x, f.y1), at(-f.x, f.y1), at(-f.x, f.y0), at(f.x, f.y0)] };
      mine.set(p.id, d);
    }
    const sig = JSON.stringify(roll);
    if (d.sig !== sig) { d.sig = sig; paintRoll(d.src, roll.rows, roll.head || HEADS); d.fresh = true; }
    out.push(d);
  }
  return out.length ? out : null;
}
