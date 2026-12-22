// A small rasteriser for traced SVGs: straight-line paths only (M, L, Z), filled and/or stroked, with `opacity`,
// `fill-opacity` and `stroke-opacity`. Enough for an image tracer's output (the portraits under content/portraits,
// scripts/shapes/portrait.mjs) without a native library. Anything else in a path's `d` throws, so a curve never
// draws as a straight line by accident.
//
//   parseSvg(text)                          -> { viewBox: [x, y, w, h], groups: [{ id, paths: [...] }] }
//   rasterise(paths, { x0, y0, x1, y1, w, h, ss })  -> Float32Array RGBA, straight alpha, 0..1
//
// Painter's order, source-over. Coverage is counted on an ss x ss grid in each pixel (nonzero winding), so edges
// and 0.9 px hair strokes come out antialiased at any scale.

const NUM = /-?\d*\.?\d+(?:e-?\d+)?/gi;

function hex(c) {
  if (!c || c === 'none') return null;
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(c.trim());
  if (!m) throw new Error(`svg-raster: colour ${c} isn't #rgb or #rrggbb`);
  let h = m[1];
  if (h.length === 3) h = h.split('').map((x) => x + x).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

function parsePath(d) {
  const subs = [];
  let cur = null;
  for (const m of d.matchAll(/([A-Za-z])([^A-Za-z]*)/g)) {
    const c = m[1], n = (m[2].match(NUM) || []).map(Number);
    if (c === 'M') {
      cur = { pts: [], closed: false }; subs.push(cur);
      for (let i = 0; i + 1 < n.length; i += 2) cur.pts.push([n[i], n[i + 1]]);
    } else if (c === 'L') {
      if (!cur) throw new Error('svg-raster: L before M');
      for (let i = 0; i + 1 < n.length; i += 2) cur.pts.push([n[i], n[i + 1]]);
    } else if (c === 'Z' || c === 'z') {
      if (cur) cur.closed = true;
      cur = cur ? { pts: [cur.pts[0]], closed: false, cont: true } : null;
      if (cur) subs.push(cur);
    } else throw new Error(`svg-raster: path command ${c} isn't supported (M, L and Z only)`);
  }
  return subs.filter((s) => s.pts.length > 1 || !s.cont);
}

function attr(a, k) { const m = new RegExp(`(?:^|\\s)${k}="([^"]*)"`).exec(a); return m ? m[1] : undefined; }

export function parseSvg(text) {
  const vb = /viewBox="([^"]*)"/.exec(text)[1].trim().split(/[\s,]+/).map(Number);
  const groups = [];
  const strip = text.replace(/<metadata[\s\S]*?<\/metadata>/g, '');
  const one = (a) => {
    const op = Number(attr(a, 'opacity') ?? 1);
    return {
      subs: parsePath(attr(a, 'd') || ''),
      fill: hex(attr(a, 'fill') ?? '#000'), fillOp: op * Number(attr(a, 'fill-opacity') ?? 1),
      stroke: hex(attr(a, 'stroke')), strokeOp: op * Number(attr(a, 'stroke-opacity') ?? 1),
      width: Number(attr(a, 'stroke-width') ?? 1),
    };
  };
  for (const g of strip.matchAll(/<g\b([^>]*)>([\s\S]*?)<\/g>/g)) {
    groups.push({ id: attr(g[1], 'id') || '', paths: [...g[2].matchAll(/<path\b([^>]*?)\/?>/g)].map((m) => one(m[1])) });
  }
  return { viewBox: vb, groups };
}

// nonzero coverage of a set of closed polygons (each [[x, y], ...] in sample units) over the sample grid of the
// pixel box [bx0, by0) .. [bx1, by1), accumulated into cov (one float per pixel of the output, 0..1)
function fillPolys(polys, ss, W, H, cov) {
  let minY = Infinity, maxY = -Infinity, minX = Infinity, maxX = -Infinity;
  const edges = [];
  for (const p of polys) {
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i + 1) % p.length];
      if (a[1] === b[1]) continue;
      const up = a[1] < b[1];
      const [lo, hi] = up ? [a, b] : [b, a];
      edges.push({ y0: lo[1], y1: hi[1], x0: lo[0], k: (hi[0] - lo[0]) / (hi[1] - lo[1]), w: up ? 1 : -1 });
      minY = Math.min(minY, lo[1]); maxY = Math.max(maxY, hi[1]);
    }
    for (const q of p) { minX = Math.min(minX, q[0]); maxX = Math.max(maxX, q[0]); }
  }
  if (!edges.length) return null;
  const SW = W * ss, SH = H * ss;
  const sy0 = Math.max(0, Math.floor(minY - 0.5)), sy1 = Math.min(SH - 1, Math.ceil(maxY + 0.5));
  if (sy0 > sy1 || maxX < 0 || minX > SW) return null;
  edges.sort((a, b) => a.y0 - b.y0);
  const touched = new Set();
  const xs = [];
  let ei = 0; const active = [];
  const inv = 1 / (ss * ss);
  for (let sy = sy0; sy <= sy1; sy++) {
    const y = sy + 0.5;
    while (ei < edges.length && edges[ei].y0 <= y) active.push(edges[ei++]);
    xs.length = 0;
    for (let i = active.length - 1; i >= 0; i--) {
      const e = active[i];
      if (e.y1 <= y) { active.splice(i, 1); continue; }
      if (e.y0 <= y) xs.push([e.x0 + (y - e.y0) * e.k, e.w]);
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a[0] - b[0]);
    let wind = 0;
    const py = (sy / ss) | 0, row = py * W;
    for (let i = 0; i < xs.length - 1; i++) {
      wind += xs[i][1];
      if (!wind) continue;
      // sample centres x + 0.5 inside [xs[i], xs[i+1])
      const a = Math.max(0, Math.ceil(xs[i][0] - 0.5)), b = Math.min(SW - 1, Math.ceil(xs[i + 1][0] - 0.5) - 1);
      for (let sx = a; sx <= b; sx++) { const p = row + ((sx / ss) | 0); cov[p] += inv; touched.add(p); }
    }
  }
  return touched;
}

function circle(cx, cy, r, n = 10) {
  const out = [];
  for (let i = 0; i < n; i++) { const t = (i / n) * Math.PI * 2; out.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]); }
  return out;
}
const area = (p) => { let s = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
const orient = (p) => (area(p) < 0 ? p.slice().reverse() : p);

// the stroke of each subpath as polygons all wound one way, so nonzero filling them is their union:
// a quad per segment and a disc at every vertex (round joins and caps)
function strokePolys(subs, hw) {
  const out = [];
  for (const s of subs) {
    const pts = s.closed ? [...s.pts, s.pts[0]] : s.pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[i + 1], dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy);
      if (l < 1e-9) continue;
      const nx = (-dy / l) * hw, ny = (dx / l) * hw;
      out.push(orient([[ax + nx, ay + ny], [bx + nx, by + ny], [bx - nx, by - ny], [ax - nx, ay - ny]]));
    }
    const n = hw > 2 ? 16 : 8;
    for (const [x, y] of pts) out.push(orient(circle(x, y, hw, n)));
  }
  return out;
}

/**
 * Rasterise `paths` (from parseSvg) over the SVG box (x0, y0)..(x1, y1) into a w x h image.
 * `background` is [r, g, b, a] (default clear). Returns Float32Array RGBA, straight alpha.
 */
export function rasterise(paths, { x0, y0, x1, y1, w, h, ss = 4, background = [0, 0, 0, 0] }) {
  const img = new Float32Array(w * h * 4);
  for (let i = 0; i < w * h; i++) img.set(background, i * 4);
  const sx = (w * ss) / (x1 - x0), sy = (h * ss) / (y1 - y0);
  const cov = new Float32Array(w * h);
  const toS = (p) => [(p[0] - x0) * sx, (p[1] - y0) * sy];
  const over = (touched, col, op) => {
    for (const p of touched) {
      const a = Math.min(1, cov[p]) * op; cov[p] = 0;
      if (a <= 0) continue;
      const o = p * 4, da = img[o + 3], na = a + da * (1 - a);
      for (let k = 0; k < 3; k++) img[o + k] = na > 0 ? (col[k] * a + img[o + k] * da * (1 - a)) / na : 0;
      img[o + 3] = na;
    }
  };
  for (const P of paths) {
    if (P.fill && P.fillOp > 0) {
      const polys = P.subs.filter((s) => s.pts.length > 2).map((s) => s.pts.map(toS));
      const t = fillPolys(polys, ss, w, h, cov);
      if (t) over(t, P.fill, P.fillOp);
    }
    if (P.stroke && P.strokeOp > 0 && P.width > 0) {
      // stroke width in samples (the x scale; the tracer's boxes are square)
      const hw = (P.width * sx) / 2;
      const polys = strokePolys(P.subs.map((s) => ({ closed: s.closed, pts: s.pts.map(toS) })), hw);
      const t = fillPolys(polys, ss, w, h, cov);
      if (t) over(t, P.stroke, P.strokeOp);
    }
  }
  return img;
}
