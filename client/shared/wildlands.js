// WILDLANDS — what the ground is between the placed regions, as one function of the world tile.
//
// Four things read this and must agree: the flight/cab floor (what the ground looks like), the void
// highway (the terrain its verge tiles carry), the walked void (the terrain its rooms describe) and
// the world map. Before this each made its own guess — the floor from the 73 tiles it held, the
// highway from a dice roll every 18 tiles — so a pilot, a driver and a walker crossing the same
// ground saw three different countries.
//
// The rules are here; the numbers are content. `content/map/wildlands.json` says which ground each
// region spreads into the country round it and where the landforms are, and
// scripts/content/bake-wildlands.mjs bakes that with the region distance fields into
// wildlands-field.js. Nothing in this file names a region or a place.
//
// ⚠ RENDER AND PROSE ONLY, with one exception: a volcano or a range with `peakTiers` is solid (landformTile).
// Nothing else may become `surfaceAt` or reach collision: "no placed tile
// here" is how regionGates and voidwalking find the edge of the world (see plugins/trucking/roadnet.js).
//
// The noise is `hnoise2`, the integer-hash lattice from landform.js, because the GL floor evaluates
// the far field in GLSL and a Math.sin hash does not survive highp.
//
// ⚠ IT IS A FACTORY, BOUND ONCE BELOW TO THE SHIPPED FIELD. The bake needs the coast and the volcano
// to carve the relief, and those are answers this file gives from the field the bake is in the
// middle of writing. Read through the shipped module instead, the bake would depend on its own
// previous output and `--check` would go stale one bake behind every region move.
import { hnoise2 } from './landform.js';
import { cellSampler, reliefTileAt, surfaceH, tierAt, tierOfH, dipAt } from './relief-rules.js';
import { chamferCells } from './relief-route.js';
import { WILDLANDS_FIELD } from './wildlands-field.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (e0, e1, v) => { const u = clamp((v - e0) / (e1 - e0), 0, 1); return u * u * (3 - 2 * u); };

const decode = (b64) => {
  if (typeof atob === 'function') { const s = atob(b64), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a; }
  return new Uint8Array(Buffer.from(b64, 'base64'));
};

// The relief planes back to their quantised integers. The bake stores each as its residual from
// the gradient predictor (left + up - upleft), so a cell is rebuilt from the three already rebuilt
// before it; height is 16 bits, split into a high and a low byte plane.
export function decodeReliefPlanes(rf) {
  const n = rf.cw * rf.ch, cw = rf.cw;
  const pred = (a, i) => { const x = i % cw, l = x ? a[i - 1] : 0, u = i >= cw ? a[i - cw] : 0, ul = x && i >= cw ? a[i - cw - 1] : 0; return l + u - ul; };
  const hi = decode(rf.planes.hHi), lo = decode(rf.planes.hLo), h = new Uint16Array(n);
  for (let i = 0; i < n; i++) h[i] = (pred(h, i) + hi[i] * 256 + lo[i]) & 0xffff;
  const p8 = (b64) => { const r = decode(b64), a = new Uint8Array(n); for (let i = 0; i < n; i++) a[i] = (pred(a, i) + r[i]) & 255; return a; };
  return { h, layered: p8(rf.planes.layered), flow: p8(rf.planes.flow), wet: p8(rf.planes.wet), lake: p8(rf.planes.lake) };
}
// A carved range's heights (scripts/content/range-carve.mjs), packed the same way: back to whole steps, 1/q of a band.
export function decodeCarve(c) {
  const hi = decode(c.hi), lo = decode(c.lo), n = c.w * c.h, v = new Uint16Array(n);
  for (let i = 0; i < n; i++) { const x = i % c.w, l = x ? v[i - 1] : 0, u = i >= c.w ? v[i - c.w] : 0, ul = x && i >= c.w ? v[i - c.w - 1] : 0; v[i] = (l + u - ul + hi[i] * 256 + lo[i]) & 0xffff; }
  return v;
}
// …and on into the units relief-rules.js reads.
function decodeRelief(rf) {
  const n = rf.cw * rf.ch, p = decodeReliefPlanes(rf);
  const out = { h: new Float32Array(n), layered: new Float32Array(n), flow: new Float32Array(n), wet: new Float32Array(n), lake: new Float32Array(n) };
  for (let i = 0; i < n; i++) {
    out.h[i] = p.h[i] / rf.q.h;
    out.layered[i] = p.layered[i] / (rf.q.frac || 255);
    out.flow[i] = p.flow[i] ? Math.pow(2, (p.flow[i] - 1) / rf.q.flow + (rf.q.flowMin || 0)) - 1 : 0;
    out.wet[i] = p.wet[i] / (rf.q.frac || 255);
    out.lake[i] = p.lake[i] / rf.q.lake;
  }
  return out;
}

export function createWildlands(F) {
  // ── the baked planes ─────────────────────────────────────────────────────────
  const P = Object.fromEntries(Object.entries(F.planes).map(([k, v]) => [k, decode(v)]));
  const REGIONS = Object.keys(F.halo);

  // Bilinear sample of a plane at a world tile. Outside the baked rect the plane is clamped, and the
  // distance planes then UNDER-report, so `inField` lets a caller know it is past the edge.
  function plane(name, x, y) {
    const a = P[name];
    const fx = clamp((x - F.x0) / F.cell, 0, F.cw - 1.001), fy = clamp((y - F.y0) / F.cell, 0, F.ch - 1.001);
    const xi = fx | 0, yi = fy | 0, u = fx - xi, v = fy - yi, i = yi * F.cw + xi;
    const p = a[i], q = a[i + 1], r = a[i + F.cw], s = a[i + F.cw + 1];
    return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v;
  }
  // Nearest-cell read (no blend) — for a plane of CATEGORIES, where averaging two ids is meaningless.
  function planeNearest(name, x, y) {
    const cx = clamp(Math.round((x - F.x0) / F.cell), 0, F.cw - 1), cy = clamp(Math.round((y - F.y0) / F.cell), 0, F.ch - 1);
    return P[name][cy * F.cw + cx];
  }
  // The route number of the highway joining two regions (content/map/routes.json), or null.
  function routeNumber(regionA, regionB) {
    const k = [regionA, regionB].sort().join('~');
    return F.routes?.[k]?.number ?? null;
  }
  // The highway type a road between two regions is built as (content/map/routes.json `type`).
  function routeType(regionA, regionB) {
    const k = [regionA, regionB].sort().join('~');
    return F.routes?.[k]?.type || 'branch';
  }
  const wildlandsRect = () => ({ x0: F.x0, y0: F.y0, x1: F.x1, y1: F.y1 });
  const inField = (x, y) => x >= F.x0 && x <= F.x1 && y >= F.y0 && y <= F.y1;
  // Past the baked rect the country is simply "deep out": far from land, far from every region.
  const distTo = (name, x, y) => {
    if (inField(x, y)) return plane(name, x, y);
    const ox = Math.max(F.x0 - x, 0, x - F.x1), oy = Math.max(F.y0 - y, 0, y - F.y1);
    return plane(name, x, y) + Math.hypot(ox, oy);
  };

  // ── the landforms ────────────────────────────────────────────────────────────
  const LANDFORMS = F.landforms.map((l) => {
    const out = { ...l };
    if (l.plume?.toward && F.centres[l.plume.toward]) {
      const [cx, cy] = F.centres[l.plume.toward], d = Math.hypot(cx - l.x, cy - l.y) || 1;
      out.ux = (cx - l.x) / d; out.uy = (cy - l.y) / d;
    }
    return out;
  });
  const landforms = () => LANDFORMS;
  // How much loose stuff the wind moves here (a halo's `drift`): tumbleweeds, dust sheets, dust
  // devils. Full inside the region, easing out over its reach. Render only.
  function driftAt(x, y) {
    let w = 0;
    for (const id of REGIONS) {
      const h = F.halo[id];
      if (!h.drift) continue;
      const d = distTo(id, x, y), k = 1 - sstep(0, h.reach * 0.8, d);
      if (k * h.drift > w) w = k * h.drift;
    }
    return w;
  }

  // A volcano: cone height 0..1 (0 at the foot), which part of it this is, and how much lava.
  function volcanoAt(l, x, y) {
    const dx = x - l.x, dy = y - l.y;
    const r = Math.hypot(dx, dy) + (hnoise2(x * 0.08, y * 0.08) - 0.5) * 7;
    if (r > l.radius) return null;
    const ang = Math.atan2(dy, dx), CR = l.crater;
    const h = r < CR ? 0.78 + (r / CR) * 0.2 : Math.pow(1 - (r - CR) / (l.radius - CR), 1.4);
    const tongue = Math.sin(ang * 5 + hnoise2(r * 0.07 + 11, ang * 3) * 3.5);
    const flow = Math.max(0, tongue) ** 14 * sstep(1, 0.25, h);        // old dark flows down the flanks
    const lava = Math.max(0, tongue) ** 40 * sstep(0.55, 0.95, h);     // live lava near the top
    const part = r < CR ? 'crater' : lava > 0.3 ? 'lava' : 'flank';
    return { h, part, flow, lava, crater: r < CR ? 1 - r / CR : 0 };
  }
  // Ash blown off a vent along its plume, 0..1.
  function plumeAt(l, x, y) {
    if (!l.plume || l.ux == null) return 0;
    const dx = x - l.x, dy = y - l.y, along = dx * l.ux + dy * l.uy, across = Math.abs(-dx * l.uy + dy * l.ux);
    if (along < -20) return 0;
    const w = l.plume.width + Math.max(0, along) * 0.55;
    const n = hnoise2(x * 0.05 + 3.1, y * 0.05 - 8.4);
    return clamp(sstep(w, w * 0.3, across + (n - 0.5) * 14) * sstep(l.plume.length, 40, along), 0, 1) * 0.9;
  }
  // Cone height at a tile, for the relief shading. 0 away from any volcano.
  function landformHeight(x, y) {
    let h = 0;
    for (const l of LANDFORMS) {
      if (l.kind === 'volcano') { const v = volcanoAt(l, x, y); if (v) h = Math.max(h, v.h); }
      else if (l.kind === 'range') h = Math.max(h, rangeCarved(l, x, y));
    }
    return h;
  }
  // THE SOLID CONE. A volcano with `peakTiers` stands up out of the ground as stacked bands of high
  // ground, the same bands a mesa is drawn in, and this is the one answer to how many bands stand
  // on a tile: the server raises the map window's empty cells by it and the cockpit floors the
  // aircraft on it, so what you see is what you hit. Whole tiles only, so both agree exactly.
  // `ledge` is a flat bench held at the height of its own centre: the one place on the mountain an
  // aircraft can set down. Within `fade` tiles of a placed tile the cone comes down to nothing, so
  // a region's edge never meets a wall of rock.
  // ⚠ THE SOLID CONE IS NARROWER THAN THE PAINTED ONE. Spread over the painted 74-tile foot it was a
  // heap of terraces; stood up inside `solidRadius` it is a steep stratovolcano rising out of its own
  // wide apron of ash and old flows, which the floor goes on painting as before.
  // The summit is about 10,500 ft on the altimeter (zToFt in world-scale.js). `breach` shows the crater
  // to anyone lower: one side of the rim is blown out, down to the lake's own level.
  // `part`: 'lava' for the pool at the bottom of the crater, 'crater' for its walls, 'ledge', 'flank'.
  function coneShape(l, x, y) {
    const dx = x - l.x, dy = y - l.y, R = Math.hypot(dx, dy), CR = l.crater, SR = l.solidRadius || l.radius;
    const r = R + ringWobble(x, y);
    if (r >= SR) return null;
    const ca = R > 1e-6 ? dx / R : 1, sa = R > 1e-6 ? dy / R : 0;
    const floor = l.craterFloor ?? 0.70, t = Math.max(0, (r - CR) / (SR - CR));
    const gap = flowGap(l, x, y, r), flow = gap.live;
    let h, part = 'flank';
    if (r < CR) {
      const u = r / CR, v = Math.max(0, (u - 0.5) / 0.5);   // the lake lies flat, and the walls stand round it
      h = floor + (1 - floor) * v * v; part = u < 0.55 ? 'lava' : 'crater';
      // the lip is broken, not turned on a lathe
      h -= (1 - floor) * 0.35 * v * v * hnoise2(ca * 3.1 + 40, sa * 3.1 + 40);
    } else {
      h = Math.pow(1 - t, l.steep ?? 1.5) * (1 - (1 - floor) * 0.35 * hnoise2(ca * 3.1 + 40, sa * 3.1 + 40) * (1 - t));
      // Barrancos: gullies cut from the lip to the foot, deepest half way down, twice as many low down.
      // Noise read round a circle, so there is no seam at due west.
      const g1 = Math.abs(2 * hnoise2(ca * 7 + 90 + t * 1.2, sa * 7 + 90) - 1), g2 = Math.abs(2 * hnoise2(ca * 17 + 150, sa * 17 + 150 + t * 2) - 1);
      h *= 1 - (l.gullies || 0) * ((1 - g1) * (1 - g1) * 0.7 + (1 - g2) * 0.3 * sstep(0.15, 0.6, t)) * sstep(0, 0.25, t) * (1 - t * 0.5) * sstep(0, 3, Math.min(gap.live, gap.cold));   // a flow has filled its gully
    }
    // The breach: inside its wedge the wall comes down to a chute running out of the lake's level.
    let cut = 1;
    if (l.breach) {
      const c = l.breach.bearing * Math.PI / 180, off = Math.abs(Math.atan2(sa * Math.cos(c) - ca * Math.sin(c), ca * Math.cos(c) + sa * Math.sin(c)));
      const w = l.breach.width * Math.PI / 180 * (1 - 0.35 * t);
      const k = sstep(w, w * 0.55, off + (hnoise2(x * 0.3, y * 0.3) - 0.5) * 0.12) * sstep(1, 0.7, t);
      if (k > 0) h += (Math.min(h, floor * Math.pow(1 - t, 1.25)) - h) * k;
      if (t < 0.4 && off < w * 1.6) cut = k;
    }
    if (gap.step) h = Math.max(0, h + gap.step / l.peakTiers);
    // Lava keeps to the floor of the chute: up on its walls it would be running uphill to the lip.
    return cut > 0.8 && flow < 0 ? { h, part: 'lava', flow } : { h, part, flow, cold: gap.cold };
  }
  // ── THE FLOWS ──
  // Live lava down the flank (`flows` on the landform) and the old cold ones beside it (`cold`, look
  // only). A flow leaves its vent (`from`, a fraction of the flank; the breach's own leaves the lake)
  // on a bearing (degrees from east, clockwise toward +y), wanders, slows, spreads at its foot and
  // stops at its reach in a round front, with a lobe broken out either side. `l.runs` is every one of
  // them, lobes included, and flowRun is its middle and half-width at a radius: what cell is lava and
  // where gl/volcano.js lays the channel are both read off it.
  for (const l of LANDFORMS) if (l.kind === 'volcano') {
    l.runs = [];
    for (const cold of [true, false]) for (const f of (cold ? l.cold : l.flows) || []) {
      const open = !cold && !!l.breach && Math.abs(f.bearing - l.breach.bearing) < l.breach.width / 2;
      const main = { seed: f.bearing, bearing: f.bearing * Math.PI / 180, wander: f.wander || 0, W: f.width || 1.5, from: open ? -0.13 : f.from ?? 0, reach: f.reach ?? 1, lobe: 0, open, cold,
        falls: f.falls ? f.falls.map((q) => ({ r: l.crater + q.at * ((l.solidRadius || l.radius) - l.crater), drop: q.drop })) : null };
      l.runs.push(main);
      if (f.lobes === 0) continue;
      for (const [side, from, reach] of [[-1, 0.70, 0.97], [1, 0.79, 0.93]]) {
        l.runs.push({ ...main, open: false, falls: null, lobe: side, W: main.W * 0.62, from: main.reach * from, reach: main.reach * reach, spread: main.W * 1.35 + 1.4 });
      }
    }
  }
  function flowRun(l, q, r) {
    const span = (l.solidRadius || l.radius) - l.crater, u = (r - l.crater) / span;
    if (u < q.from || u > q.reach) return null;
    const k = Math.max(0, u / q.reach), end = (q.reach - u) * span;
    let c = q.bearing + q.wander * Math.sin(r * 0.19 + q.seed) * 0.6 * sstep(0, 0.35, u);
    if (q.lobe) c += q.lobe * q.spread * sstep(0, 1, (u - q.from) / (q.reach - q.from)) / r;
    let w = q.W * (1 - 0.3 * k) + 0.35 * Math.sin(r * 0.7 + q.seed * 3) * Math.min(1, q.W / 3);
    if (!q.lobe) w *= 1 + 0.45 * sstep(0.72, 0.92, k);
    const n = 1 - Math.min(1, end / Math.max(1, w));
    w *= Math.sqrt(1 - n * n);
    if (!q.open) w *= sstep(-0.3, 1.6, (u - q.from) * span);
    return { c, w, k };
  }
  // The cone's rings aren't true circles: a point's radius is its distance plus this.
  const ringWobble = (x, y) => (hnoise2(x * 0.11, y * 0.11) - 0.5) * 3;
  // Where a run's middle is at a radius, in world tiles, or null.
  function flowAt(l, q, r) {
    const f = flowRun(l, q, r);
    if (!f) return null;
    let R = r;
    for (let i = 0; i < 6; i++) R = r - ringWobble(l.x + Math.cos(f.c) * R, l.y + Math.sin(f.c) * R);
    f.x = l.x + Math.cos(f.c) * R; f.y = l.y + Math.sin(f.c) * R;
    return f;
  }
  // A rock step the lava falls over (`falls` on a flow: how far down the flank, and the drop in bands).
  // The ground is lifted toward the lip above it and let down into a hollow below, so the way is easy,
  // then a cliff, then easy, and it's back to the mountain's own slope four tiles either side.
  const FALL_REACH = 4;
  function fallStep(falls, r) {
    let h = 0;
    for (const f of falls) {
      const d = r - f.r;
      if (d <= -FALL_REACH || d >= FALL_REACH) continue;
      const up = sstep(-FALL_REACH, -0.25, d), down = 1 - sstep(0.25, FALL_REACH, d), k = clamp((d + 0.25) / 0.5, 0, 1);
      h += f.drop * 0.5 * (up * (1 - k) - down * k);
    }
    return h;
  }
  // How far outside the nearest live and the nearest cold flow a point is, in tiles; negative inside.
  function flowGap(l, x, y, r) {
    const out = { live: 99, cold: 99, step: 0 };
    if (!l.runs || !l.runs.length) return out;
    const a = Math.atan2(y - l.y, x - l.x);
    for (const q of l.runs) {
      const f = flowRun(l, q, r);
      if (!f) continue;
      let d = a - f.c; d -= Math.round(d / 6.2831853) * 6.2831853;
      const g = Math.abs(d * r) - f.w;
      if (q.cold) { if (g < out.cold) out.cold = g; } else if (g < out.live) out.live = g;
      if (q.falls && g < 5) out.step = fallStep(q.falls, r) * (1 - sstep(1.2, 5, g));
    }
    return out;
  }
  // ── A MOUNTAIN RANGE (kind 'range') ──
  // `spine` is the crest: [x, y, height 0..1 of peakTiers, half-width in tiles] per node, so high and low
  // nodes along it are the summits and the passes. Off the crest the ground falls away in spurs: the
  // half-width swings along the ridge, a different swing each side, so buttresses run down between
  // valleys the way a real range drains. 0..1, 0 off it. Solid like the cone, and the same one answer
  // for the server's cells, the cockpit's floor, the map and the mesh (gl/volcano.js).
  for (const l of LANDFORMS) if (l.kind === 'range') {
    let len = 0, x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    l.segs = [];
    l.spine.forEach(([x, y, h, w], i) => {
      x0 = Math.min(x0, x - w - 8); x1 = Math.max(x1, x + w + 8); y0 = Math.min(y0, y - w - 8); y1 = Math.max(y1, y + w + 8);
      if (!i) return;
      const [ax, ay, ah, aw] = l.spine[i - 1], L = Math.hypot(x - ax, y - ay) || 1;
      l.segs.push({ ax, ay, ux: (x - ax) / L, uy: (y - ay) / L, L, ah, dh: h - ah, aw, dw: w - aw, s0: len });
      len += L;
    });
    l.box = { x0, y0, x1, y1 };
  }
  function rangeShape(l, x, y) {
    const B = l.box;
    if (x < B.x0 || x > B.x1 || y < B.y0 || y > B.y1) return 0;
    const px = x + (hnoise2(x * 0.05 + 3.1, y * 0.05) - 0.5) * 13 + (hnoise2(x * 0.16, y * 0.16 + 8.3) - 0.5) * 4;
    const py = y + (hnoise2(x * 0.05, y * 0.05 - 6.7) - 0.5) * 13 + (hnoise2(x * 0.16 + 4.9, y * 0.16) - 0.5) * 4;
    let best = 0;
    for (const g of l.segs) {
      const rx = px - g.ax, ry = py - g.ay, q = rx * g.ux + ry * g.uy, t = clamp(q / g.L, 0, 1);
      const ox = rx - g.ux * g.L * t, oy = ry - g.uy * g.L * t, d = Math.hypot(ox, oy), W = g.aw + g.dw * t;
      if (d >= W) continue;
      const H = g.ah + g.dh * t, u = d / W, s = g.s0 + clamp(q, -12, g.L + 12), side = rx * -g.uy + ry * g.ux < 0 ? 17.3 : 53.9;
      // the crest itself is notched; the spurs open out below it
      const n1 = Math.abs(2 * hnoise2(s * 0.105 + side, u * 1.1 + side) - 1), n2 = Math.abs(2 * hnoise2(s * 0.27 - side, u * 2.3 + side) - 1);
      const v = u * (1 + 1.15 * (n1 * 0.7 + n2 * 0.3 * (0.4 + u)) * sstep(0, 0.35, u));
      if (v >= 1) continue;
      // summits stand up as points with notches between, at two sizes
      const crest = 1 - 0.30 * Math.abs(2 * hnoise2(s * 0.085 + 7.7, 2.5) - 1) - 0.13 * Math.abs(2 * hnoise2(s * 0.31, 9.1) - 1);
      const h = H * crest * Math.pow(1 - v, 1.35);
      if (h > best) best = h;
    }
    return best;
  }
  // ── …AND THE RANGE AS WATER LEFT IT ──
  // rangeShape is where a range may stand and what the ground round it goes by. What stands there is the carving of it
  // (scripts/content/range-carve.mjs, baked into the field): the mesh, the cockpit's floor, the server's cells and the map
  // all read this. Until a field has been carved, which is only ever inside the bake, it's rangeShape.
  const CARVED = new Map();
  function rangeCarved(l, x, y) {
    const c = F.carve?.[l.id];
    if (!c) return rangeShape(l, x, y);
    const fx = (x - c.x0) / c.step, fy = (y - c.y0) / c.step;
    if (!(fx >= 0 && fy >= 0 && fx < c.w - 1 && fy < c.h - 1)) return 0;
    let v = CARVED.get(l.id);
    if (!v) CARVED.set(l.id, (v = decodeCarve(c)));
    const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, k = j * c.w + i;
    return ((v[k] * (1 - a) + v[k + 1] * a) * (1 - b) + (v[k + c.w] * (1 - a) + v[k + c.w + 1] * a) * b) / (c.q * l.peakTiers);
  }
  for (const l of LANDFORMS) if (l.ledge) { const v = coneShape(l, l.ledge.x, l.ledge.y); l.ledgeH = v ? v.h : 0; }
  // The cone at a point, in bands (unrounded), or null. The renderer draws the smooth surface off
  // this and the cockpit floors the aircraft on it; the server's map window rounds it to whole bands
  // at whole tiles (landformTile), which is what GLASS 1 draws and what the map reads.
  function coneAt(x, y) {
    let best = null;
    for (const l of LANDFORMS) {
      if (!l.peakTiers) continue;
      if (l.kind === 'range') {
        const h = rangeCarved(l, x, y);
        if (h <= 0) continue;
        const bands = h * sstep(0, l.fade || 10, distTo('land', x, y)) * l.peakTiers;
        if (bands > 0 && (!best || bands > best.bands)) best = { bands, part: 'ridge', id: l.id, name: l.name };
        continue;
      }
      if (l.kind !== 'volcano') continue;
      const v = coneShape(l, x, y);
      if (!v) continue;
      // The bench is dead flat inside its radius and eases into the slope round it.
      const ld = l.ledge ? Math.hypot(x - l.ledge.x, y - l.ledge.y) - l.ledge.r : 1e9, ledge = ld <= 0;
      const k = sstep(0, l.fade || 10, distTo('land', x, y));
      const bands = (ld < 4 ? l.ledgeH + (v.h - l.ledgeH) * sstep(0, 4, ld) : v.h) * k * l.peakTiers;
      if (bands > 0 && (!best || bands > best.bands)) best = { bands, part: ledge ? 'ledge' : v.part, id: l.id, name: l.name, flow: v.flow, cold: v.cold };
    }
    return best;
  }
  const landformBands = (x, y) => coneAt(x, y)?.bands || 0;
  // ⚠ KEPT BY TILE: a pilot's window asks it for 5,300 empty cells and their neighbours every push.
  const TILE_CACHE = new Map();
  function landformTile(x, y) {
    x = Math.round(x); y = Math.round(y);
    const key = (x + 32768) * 65536 + (y + 32768), hit = TILE_CACHE.get(key);
    if (hit !== undefined) return hit;
    const c = coneAt(x, y), tier = c ? Math.round(c.bands) : 0;
    const out = tier > 0 ? Object.freeze({ tier, part: c.part, id: c.id, name: c.name }) : null;
    if (TILE_CACHE.size >= 100000) TILE_CACHE.clear();
    TILE_CACHE.set(key, out);
    return out;
  }
  const landformTier = (x, y) => landformTile(x, y)?.tier || 0;

  // ── the answer ───────────────────────────────────────────────────────────────
  //
  // { sea, blend: [[biome, weight], …] summing to 1, biome (the dominant one), terrain (a
  //   content terrain key for a tile), landform: { id, name, part } | null, into }
  //
  // `blend` is what a renderer mixes colours from; `terrain` is what a tile or a room is.
  function wildlandsAt(x, y) {
    const wob = ((hnoise2(x * 0.09, y * 0.09) - 0.5) + (hnoise2(x * 0.23, y * 0.23) - 0.5) * 0.45) * 6;
    const dL = distTo('land', x, y), dW = inField(x, y) ? plane('bay', x, y) : 1e9;
    const south = inField(x, y) ? plane('baySouth', x, y) - 128 : 0;
    // The sea: the bay running out north of itself, or anywhere north of the coast line.
    const coast = F.coastY + wob * 1.6 + (hnoise2(x * 0.018, 7.3) - 0.5) * 14;
    if ((dW + wob < dL && south > wob) || (y < coast && dL > 3 + wob * 0.5)) {
      return { sea: true, blend: [['water', 1]], biome: 'water', terrain: 'water', landform: null, into: 0 };
    }

    // The region's own edge carries on past its rim for a few tiles, so a cliff line, a lava bed or a
    // scree slope that runs into the region's border finishes instead of being cut off by it. The
    // lookup is jittered so the 4-tile bake does not show as blocks, and the edge of the band is
    // SHARP (a 1.5-tile step, noise-warped) because a mesa has a rim, not a gradient.
    if (P.edge && inField(x, y)) {
      const jx = (hnoise2(x * 0.37 + 5.1, y * 0.37) - 0.5) * 5, jy = (hnoise2(x * 0.37, y * 0.37 - 9.7) - 0.5) * 5;
      const ter = F.edgeTerrains[planeNearest('edge', x + jx, y + jy)];
      const reach = ter ? (F.edge[ter] ?? F.edge.default ?? 0) : 0;
      if (reach > 0) {
        const d = dL + (hnoise2(x * 0.19 - 2.3, y * 0.19 + 4.4) - 0.5) * reach * 0.9;
        if (d < reach) {
          // A tableland keeps its top and ends in a rim: plateau inside the band, cliff at its edge.
          const high = ter === 'cliff' || ter === 'plateau' || ter === 'ramp';
          const t = high ? (d < reach - 2 ? 'plateau' : 'cliff') : ter;
          const biome = TERRAIN_BIOME[t] || t;
          return { sea: false, blend: [[biome, 1]], biome, terrain: t, landform: null, into: 0, edge: true };
        }
      }
    }

    // Base country: dirt at the edge of the built world going over to rust mesa further out.
    const into = clamp((dL - 1) / 26, 0, 1);
    const rr = clamp(into * 0.7 + hnoise2(x * 0.06, y * 0.06) * 0.6 - 0.15, 0, 1);
    const w = new Map([['badlands', 1 - rr], ['redrock', rr]]);
    const add = (b, k) => w.set(b, (w.get(b) || 0) + k);

    // Region halos: each region's ground spreads out from its edge, warped by noise so the edge of
    // the halo is not a ring. Weights are normalised, so two halos that meet mix.
    const nz = (hnoise2(x * 0.045, y * 0.045) - 0.5) * 22 + (hnoise2(x * 0.13, y * 0.13) - 0.5) * 7;
    let sw = 0; const hw = [];
    for (const r of REGIONS) {
      const h = F.halo[r], k = sstep(h.reach, 0, distTo(r, x, y) + nz);
      if (k > 0) { hw.push([h.biome, k]); sw += k; }
    }
    if (sw > 0) {
      const keep = 1 - Math.min(1, sw) * 0.92;
      for (const [b, v] of w) w.set(b, v * keep);
      for (const [b, k] of hw) add(b, (k / sw) * Math.min(1, sw) * 0.92);
    }

    // Landforms: ash fall first (it lies over everything under the plume), then the cone itself.
    let landform = null;
    for (const l of LANDFORMS) {
      if (l.kind === 'range') {
        // Old lava, bare high up and buried in its own broken rock lower down.
        const h = rangeShape(l, x, y);
        if (h <= 0) continue;
        const k = sstep(0, 0.12, h), up = sstep(0.1, 0.5, h);
        for (const [b, val] of w) w.set(b, val * (1 - k));
        add('basalt', k * (0.35 + 0.65 * up)); add('ash', k * 0.65 * (1 - up));
        if (h > 0.1) landform = { id: l.id, name: l.name, part: 'ridge', h };
        continue;
      }
      if (l.kind !== 'volcano') continue;
      const ash = plumeAt(l, x, y);
      if (ash > 0) { for (const [b, v] of w) w.set(b, v * (1 - ash)); add('ash', ash); }
      const v = volcanoAt(l, x, y);
      if (!v) continue;
      const k = sstep(0, 0.12, v.h);
      for (const [b, val] of w) w.set(b, val * (1 - k));
      if (v.part === 'crater') add('lava', k);
      // Bare basalt up high, going over to the ash the mountain has thrown on its own lower slopes.
      else { const up = sstep(0.08, 0.55, v.h); add('basalt', k * up * (1 - v.lava)); add('ash', k * (1 - up) * (1 - v.lava)); add('lava', k * v.lava); }
      if (v.h > 0.12) landform = { id: l.id, name: l.name, part: v.part, h: v.h };
    }

    const blend = [...w].filter(([, v]) => v > 0.001).sort((a, b) => b[1] - a[1]);
    const tot = blend.reduce((s, [, v]) => s + v, 0) || 1;
    for (const e of blend) e[1] /= tot;
    const biome = blend[0][0];
    return { sea: false, blend, biome, terrain: BIOME_TERRAIN[biome] || 'scrub', landform, into };
  }

  // Colour for a tile given a palette of biome → [r,g,b] (the renderer's BIOME_GROUND). The map and
  // the floor both come through here so they cannot mix a blend two different ways.
  function wildlandsColour(x, y, palette, at = wildlandsAt(x, y)) {
    let r = 0, g = 0, b = 0;
    for (const [k, v] of at.blend) { const c = palette[k] || palette.badlands; r += c[0] * v; g += c[1] * v; b += c[2] * v; }
    return [r, g, b];
  }

  // ── the relief ───────────────────────────────────────────────────────────────
  //
  // The carved country (docs/proposals/wildlands-relief.md): one eroded height field with cliff
  // bands where hard beds outcrop. Phase 2: the World Map draws it and nothing in play reads it.
  // A field baked before the relief existed has none, and both readers then answer flat ground.
  //
  // ⚠ ASK ONLY ABOUT UNPLACED GROUND. The planes hold 0 under a region, and a placed tile's terrain
  // is its own `flags.terrain`, never this.
  let V = null, D = null;
  if (F.relief) {
    const rf = F.relief, S = (p) => cellSampler(p, rf.x0, rf.y0, rf.cell, rf.cw, rf.ch);
    D = decodeRelief(rf);
    V = { h: S(D.h), layered: S(D.layered), flow: S(D.flow), wet: S(D.wet), lake: S(D.lake), caps: rf.caps, dip: rf.dip, rules: rf.rules, zScale: rf.zScale };
  }
  // { z (world z), h (tier units), tier, step, flow, wet, form, biome, terrain } or null with no relief.
  // A caller that already has wildlandsAt for the tile passes it, and saves asking twice.
  function reliefAt(x, y, at = wildlandsAt(x, y)) {
    if (!V) return null;
    const r = reliefTileAt(V, x, y, at);
    r.z = r.h * V.zScale;
    return r;
  }
  // The height of the ground at a tile, in world z. 0 under a region, at the shore and with no relief.
  const groundZ = (x, y) => (V ? surfaceH(V, x, y) * V.zScale : 0);

  // Raised ground at a tile, as the void corridor builds it: null on the valley floor (tier 0),
  // otherwise 'plateau' where no neighbour sits lower and 'cliff' where one does, so the step from
  // tier 1 up to tier 2 is a rim as much as the step up from the floor. `groundTierAt` is which band
  // the tile stands on; the corridor ships it and the windshield stacks the massif by it.
  const groundTierAt = (x, y) => (V ? tierAt(V, x, y) : 0);
  function highGroundAt(x, y) {
    if (!V) return null;
    const t = groundTierAt(x, y);
    if (t < 1) return null;
    return groundTierAt(x + 1, y) >= t && groundTierAt(x - 1, y) >= t && groundTierAt(x, y + 1) >= t && groundTierAt(x, y - 1) >= t ? 'plateau' : 'cliff';
  }

  // ── THE GROUND OUT THERE, AS ONE ANSWER ───────────────────────────────────────
  //
  // What the carved relief says the ground IS on an unplaced tile, for three readers that used to
  // disagree: the floor's colour (groundColour, near and far), the void corridor's verge cells
  // (plugins/trucking/corridor.js) and the walked void's rooms (plugins/voidwalking). Before this the
  // floor painted the halo blend, the verge rolled scrub, ash, red rock or marsh every 18 tiles, and
  // a walker rolled again, so a highway ran through a 48-tile stripe of ground unrelated to the
  // country either side of it.
  //
  // { ground: a ground-palette key or null, terrain: a real terrain a person can walk and a truck can
  //   cross, tint: how far the floor's colour moves from the halo blend toward the ground's own }.
  //
  // ⚠ THE TERRAIN IS ALWAYS PASSABLE AND FLAT. A cliff, a ramp, a plateau top and scree all become
  // the ground they are made of: the verge inside HIGH_OFF is flat road country, and the walker's
  // line always has a way through (raised ground past the road is a massif, drawn, not walked).
  // ⚠ THE TINT FADES TO NOTHING AT A REGION'S RIM (the same 6-tile band as the relief's shading), so
  // the halo a region spreads into the country around it is untouched where it meets the region.
  // ⚠ THE VOLCANO AND THE EDGE BAND keep the blend: their ground is wildlandsAt's, not the relief's.
  // `out` is true for ground at least a tile clear of anything placed.
  // ⚠ CACHED BY WHOLE TILE AND FROZEN: the corridor asks it for every cell of every window push and
  // the truck's surface check every tick, and under it is a relief read of about ten microseconds.
  // Bounded and cleared whole. A fractional tile is computed and not kept.
  const GROUND_CACHE = new Map();
  function wildGroundAt(x, y, at) {
    const whole = Number.isInteger(x) && Number.isInteger(y), key = whole ? (x + 32768) * 65536 + (y + 32768) : 0;
    if (whole) { const hit = GROUND_CACHE.get(key); if (hit) return hit; }
    if (!at) at = wildlandsAt(x, y);
    let g;
    if (at.sea) g = { ground: 'water', terrain: 'sand', tint: 0, out: false };
    // A region's edge band carries its own terrain on past the rim, cliff line and all; a verge or a
    // walker there takes the flat ground it is made of (EDGE_FLAT), never a rim nobody can cross.
    else if (at.edge || at.landform || !V) g = { ground: null, terrain: EDGE_FLAT[at.terrain] || at.terrain, tint: 0, out: at.into > 0 };
    else {
      const w = WILD_GROUND[reliefAt(x, y, at).biome] || WILD_GROUND.badlands;
      g = { ground: w[0], terrain: w[1], tint: w[2] * sstep(0, 6, distTo('land', x, y)), out: at.into > 0 };
    }
    Object.freeze(g);
    if (whole) { if (GROUND_CACHE.size >= 150000) GROUND_CACHE.clear(); GROUND_CACHE.set(key, g); }
    return g;
  }
  // The floor's colour at a tile: the halo blend, moved toward the relief's ground. The flight floor
  // (near and far), the GL far field and the verge cells all come through here, so none of them can
  // draw a seam against another.
  function groundColour(x, y, palette, at = wildlandsAt(x, y)) {
    const c = wildlandsColour(x, y, palette, at);
    const g = wildGroundAt(x, y, at);
    if (!g.ground || !(g.tint > 0) || !palette[g.ground]) return c;
    const p = palette[g.ground], k = g.tint;
    return [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, c[2] + (p[2] - c[2]) * k];
  }

  // What the flight floor shades from, on the relief's own cells: `z` the ground height in world z
  // (smooth, no sample warp) and `w` how far into the wildlands a cell is, 0 under a region and 1
  // past a 6-tile band round its rim. The floor fades its old badland terraces out by `w` and adds
  // the relief in, so a region keeps the shading it was authored with and the country between
  // shows the cliffs the corridor builds. gl/floor.js samples the same two planes as a texture.
  // ⚠ ONE GRID FOR BOTH FLOORS. The JS raster carries the near side and the shader the far side,
  // and a field the two sampled differently is a ring of mismatched hillshade at the window edge.
  // So both read these planes, bilinear, at the same cell centres.
  let shadeP;
  function reliefShadePlanes() {
    if (shadeP !== undefined) return shadeP;
    if (!V) return (shadeP = null);
    const rf = F.relief, n = rf.cw * rf.ch, z = new Float32Array(n), w = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = rf.x0 + (i % rf.cw) * rf.cell, y = rf.y0 + ((i / rf.cw) | 0) * rf.cell;
      z[i] = D.h[i] * rf.zScale;
      w[i] = sstep(0, 6, distTo('land', x, y));
    }
    const S = (p) => cellSampler(p, rf.x0, rf.y0, rf.cell, rf.cw, rf.ch);
    return (shadeP = { z, w, cw: rf.cw, ch: rf.ch, x0: rf.x0, y0: rf.y0, cell: rf.cell, zAt: S(z), wAt: S(w) });
  }

  // The relief's cells as relief-route.js reads them, built once on first use: height, tier,
  // drainage, which cells are closed (the sea, a placed region) and how far each is from raised
  // ground. About 56,000 cells; nothing builds it until a road is routed.
  let grid = null;
  function reliefGrid() {
    if (grid || !V) return grid;
    const rf = F.relief, n = rf.cw * rf.ch, d = D;
    const tier = new Int8Array(n), closed = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const x = rf.x0 + (i % rf.cw) * rf.cell, y = rf.y0 + ((i / rf.cw) | 0) * rf.cell;
      tier[i] = tierOfH(rf.caps, d.h[i] + dipAt(rf.dip, x, y), d.layered[i]);
      if (wildlandsAt(x, y).sea || distTo('land', x, y) < 1) closed[i] = 1;
    }
    const high = chamferCells(rf.cw, rf.ch, rf.cell, (i) => tier[i] >= 1);
    grid = { cw: rf.cw, ch: rf.ch, cell: rf.cell, x0: rf.x0, y0: rf.y0, h: d.h, tier, flow: d.flow, closed, high, roads: rf.roads || {} };
    return grid;
  }

  // Tiles from the bay's own water (the baked `bay` plane, on its 4-tile grid). Render only: the far
  // floor asks it where wildlandsAt can't answer, on a region's placed tiles.
  function bayDist(x, y) { return inField(x, y) ? plane('bay', x, y) : 1e9; }
  // The uncarved range, for what lies under it: a valley floor is still the range's own ground.
  const rangeHeight = (x, y) => { let h = 0; for (const l of LANDFORMS) if (l.kind === 'range') h = Math.max(h, rangeShape(l, x, y)); return h; };
  return { driftAt, rangeHeight, flowAt, wildlandsAt, bayDist, wildlandsColour, landformHeight, landformTile, landformTier, landformBands, coneAt, landforms, routeNumber, routeType, wildlandsRect, inField, reliefAt, groundZ, highGroundAt, groundTierAt, reliefGrid, reliefShadePlanes, wildGroundAt, groundColour, reliefView: V };
}

// The relief's reading of a tile (relief-rules.js RELIEF_BIOMES) → [ground-palette key, the passable
// terrain a verge or a void room takes, how far the floor moves toward that ground]. Grass, a dry
// wash, scree and the lakebeds are the grounds the halo blend never had; the rock country moves
// only a little, because the blend already reads as it.
const WILD_GROUND = {
  prairie: ['prairie', 'grass', 0.72], wash: ['wash', 'gravel', 0.7], scree: ['scree', 'gravel', 0.55],
  hardpan: ['hardpan', 'hardpan', 0.6], alkali: ['alkali', 'alkali', 0.65], scrub: ['scrub', 'scrub', 0.45],
  badlands: ['badlands', 'scrub', 0.25], redrock: ['redrock', 'redrock', 0.3], ramp: ['scree', 'gravel', 0.35],
  cliff: ['redrock', 'redrock', 0.3], plateau: ['redrock', 'redrock', 0.3],
  ash: [null, 'ash', 0], basalt: [null, 'basalt', 0], lava: [null, 'basalt', 0], water: ['water', 'sand', 0],
};
const EDGE_FLAT = { cliff: 'redrock', plateau: 'redrock', ramp: 'redrock', scree: 'gravel', water: 'sand' };

// Terrain → biome, for the edge band (the same mapping plugins/flight/biomes.js TERRAIN_BIOME makes
// for a placed tile; only the terrains a region edge actually carries are needed here).
const TERRAIN_BIOME = {
  dirt: 'badlands', sand: 'badlands', gravel: 'badlands', marsh: 'badlands', scree: 'badlands',
  grass: 'parkland', park: 'park', forest: 'forest', ramp: 'plateau',
};

// Biome → the content terrain key a tile or void room carries. Terrains are what the rest of the
// game (flags.terrain, prose, the auto-tiler) understands; several biomes are only colours.
export const BIOME_TERRAIN = {
  badlands: 'scrub', redrock: 'redrock', scarlet: 'redrock', ash: 'ash', scrub: 'scrub',
  hardpan: 'hardpan', basalt: 'basalt', lava: 'basalt', water: 'water',
  cliff: 'cliff', plateau: 'plateau', deadwood: 'deadwood', sinter: 'sinter', alkali: 'alkali',
};

// ── bound to the shipped field ──────────────────────────────────────────────
const W = createWildlands(WILDLANDS_FIELD);
export const wildlandsAt = W.wildlandsAt;
export const bayDist = W.bayDist;
export const wildlandsColour = W.wildlandsColour;
export const landformHeight = W.landformHeight;
export const landforms = W.landforms;
export const rangeHeight = W.rangeHeight;
export const flowAt = W.flowAt;
export const BAND_Z = 0.42;   // how tall a band of a landform is drawn, tiles (windshield.js CLIFF_TIER)
export const landformTile = W.landformTile;
export const landformTier = W.landformTier;
export const landformBands = W.landformBands;
export const coneAt = W.coneAt;
export const routeNumber = W.routeNumber;
export const routeType = W.routeType;
export const wildlandsRect = W.wildlandsRect;
export const inField = W.inField;
export const reliefAt = W.reliefAt;
export const groundZ = W.groundZ;
export const highGroundAt = W.highGroundAt;
export const groundTierAt = W.groundTierAt;
export const driftAt = W.driftAt;
export const reliefGrid = W.reliefGrid;
export const reliefShadePlanes = W.reliefShadePlanes;
export const wildGroundAt = W.wildGroundAt;
export const groundColour = W.groundColour;
