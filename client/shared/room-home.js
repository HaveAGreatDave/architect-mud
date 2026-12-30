// LAYING OUT A HOME: a flat with no studio plan (room-layout.js studioPlan), a long room in a tower or a bedsit.
//
// Everything else that hasn't been given a spot goes round the walls one piece at a time (placeSpot). In a flat that put
// the fridge, the freezer and the sink on three walls, a wardrobe out in the middle of the floor, and the set where
// nobody could sit in front of it (Solenne 6-A and twenty more, 2026-12-28). A home is furnished by what goes with what:
//   bed        a corner at the back, its head on a wall and not on glass, away from the front door
//   wardrobe   by the bed
//   kitchen    one run: the first unit goes where the whole run fits, nearest the front door, and the rest stand flush
//              against it
//   set        a wall with room for the sofa opposite, away from the front door
//   sofa       in front of the set, the chairs beside it, the coffee table before it
//   dining     out in the floor by the kitchen, its chairs round it
//   desk       at the window, its chair pulled up
// Each piece names the places that would do and what each costs, in metres or thereabouts (homeSpot). layHome puts the
// whole flat down in a few orders, since a bed in the best corner can cost the kitchen its wall, and takes the cheapest
// one you can walk round. Pure and the same every time: no random numbers and no clock.
//
// ⚠ room-layout.js imports this and this imports it. Nothing here may read one of its names while the file loads.
import {
  facing, footprint, stretchOf, onSide, hungOf, waysIn, floorBefore, resolveSpot, placeSpot, pieceBoxes, roomLayout, roomNearFree, roomPath, seatApproach, WASH_FORMS,
} from './room-layout.js';

export const isHomeSpec = (S) => !!S?.home && !S.plan && (S.unit || 'm') !== 'ft';
// what opens or is worked at wants this much floor in front of it, metres, and nothing's set down there. It's given up
// before a piece is left with nowhere to go
const OPENS = 0.75;
const opens = (p) => ['wardrobe', 'cold', 'sink', 'store'].includes(p.arche) || (p.arche === 'hob' && p.form !== 'microwave') || p.form === 'desk';
export const inKitchen = (a, f) => a === 'cold' || (a === 'sink' && !WASH_FORMS.includes(f)) || (a === 'hob' && f !== 'microwave') || (a === 'surface' && (f === 'counter' || f === 'module' || f === 'corner'));
// a seat for a table or a desk, not one you'd watch the set from
const pulledUp = (a, f) => a === 'seat' && (f === 'chair' || f === 'stool' || f === 'office');
const r2 = (x) => Math.round(x * 100) / 100;
const quarter = (t) => ((Math.round(t) % 360) + 360) % 360;
const meets = (a, b, e = 0.01) => a[0] < b[1] - e && a[1] > b[0] + e && a[2] < b[3] - e && a[3] > b[2] + e;
const grown = (a, g) => [a[0] - g, a[1] + g, a[2] - g, a[3] + g];

// The places at a table for a chair, one each side first so a pair sits facing, or for a bench along it: [{ at, turn }]
function seatsAt(t, [w, d]) {
  const [fu, fv] = facing(t.turn), su = -fv, sv = fu, out = [];
  const put = (x, z, du, dv) => out.push({ at: [r2(t.u + su * x + fu * z), r2(t.v + sv * x + fv * z)], turn: quarter(Math.atan2(du, -dv) * 180 / Math.PI) });
  const long = t.w >= 1.3 && w < 0.8 ? [-t.w / 4, t.w / 4] : [0], z = t.d / 2 + d / 2 + 0.01, x = t.w / 2 + d / 2 + 0.01;
  for (const q of long) { put(q, z, -fu, -fv); put(-q, -z, fu, fv); }
  put(x, 0, -su, -sv); put(-x, 0, su, sv);
  return out;
}
// Where somebody sits to watch the set `t`: `b` metres out from it and `x` to one side, turned to it
function before(t, sd, bs, xs) {
  const [fu, fv] = facing(t.turn), su = -fv, sv = fu;
  return bs.flatMap((b) => xs.map((x) => ({ at: [r2(t.u + fu * (b + sd / 2) + su * x), r2(t.v + fv * (b + sd / 2) + sv * x)], turn: quarter(t.turn + 180), x, b })));
}

// Whether somebody on `o` is turned to the set `t` and has its picture and not its edge: from a bed, anywhere ahead of
// the pillows. The gate holds a home to the same (scripts/content/room-pieces-lib.mjs)
export function watches(o, t) {
  const du = t.u - o.u, dv = t.v - o.v, r = Math.hypot(du, dv), [gu, gv] = facing(o.turn), [fu, fv] = facing(t.turn);
  return r > 1 && r < 6.5 && (gu * du + gv * dv) / r > (o.arche === 'bed' ? 0.3 : 0.8) && -(fu * du + fv * dv) / r > 0.6;
}

// Where one piece goes among `have` (placeSpot's resolved pieces), or null to leave it to placeSpot's own rules.
// `group` is { run, sit, seats, nth, memo }: the lengths of kitchen still to go down with this piece, who'll sit at this
// set, how many chairs there are for this table, which of a bed's places to take, and what's been worked out already. `note.k` comes back as what the place cost.
export function homeSpot(S, have, { arche, form, dims, crt, group, fitsAs, note = {} }) {
  const hu = S.w / 2, D = S.d, [w, d] = dims, near = (a, q) => Math.hypot(a.u - q.u, a.v - q.v);
  const hung = (a, f, c) => (a === 'screen' && !c) || hungOf(a, f);
  const floor = have.filter((p) => !p.spot?.on && p.form !== 'rug' && p.form !== 'awning' && !p.flat && !hung(p.arche, p.form, p.crt));
  const find = (f) => have.find((p) => !p.spot?.on && f(p));
  const doors = waysIn(S).filter((x) => x.main).map((x) => { const m = (x.a + x.b) / 2; return x.wall === 'front' ? { u: m, v: 0 } : x.wall === 'back' ? { u: m, v: D } : { u: x.wall === 'left' ? -hu : hu, v: m }; });
  const toDoor = (q) => q.door ?? Math.min(9, ...doors.map((o) => near(o, q))), byDoor = (q, m = 2) => Math.max(0, m - toDoor(q)) * 1.5;
  // how much of a stretch of wall is floor-to-ceiling glass, 0 to 1
  const glassOn = (wall, a, b) => Math.min(1, (S.windowless ? [] : S.windows || []).reduce((n, g) => n + (g.wall === wall && g.kind === 'curtain' ? Math.max(0, Math.min(b, g.b) - Math.max(a, g.a)) / (b - a) : 0), 0));
  const glass = (q) => q.glass ?? (q.wall ? glassOn(q.wall, ...stretchOf(q.wall, q)) : 0);
  const span = (wall) => (onSide(wall) ? [0, D] : [-hu, hu]);
  // how far its nearer end is from the corner of its wall, so what's left of the wall is one stretch
  const loose = (q) => { if (q.loose !== undefined) return q.loose; if (!q.wall) return 1; const [lo, hi] = span(q.wall), [a, b] = stretchOf(q.wall, q); return Math.min(a - lo, hi - b); };
  // every place along the walls for something `len` long: every 10 cm, both ends, and up against what's
  // there. Each is { c, q }, the spot and where it puts a piece that size
  // (how far that is from the door, how much of it's glass and how far it is from a corner don't change as the flat fills
  // up, so layHome keeps them from one try to the next in `memo`: worked out afresh they were most of the search)
  const memo = group?.memo || new Map();
  const put = (c, ds) => { const q = resolveSpot(S, c, ds); q.door = toDoor(q); q.glass = glass(q); q.loose = loose(q); return { c, q }; };
  const kept = (key, make) => { let l = memo.get(key); if (!l) memo.set(key, l = make()); return l; };
  const walls = (len = w, ds = dims) => ['left', 'right', 'back', 'front'].flatMap((wall) => {
    const [lo, hi] = span(wall), h = len / 2;
    if (hi - lo < len + 0.02) return [];
    const along = (at) => [...at].filter((a) => a >= lo + h - 1e-6 && a <= hi - h + 1e-6).map((a) => put({ wall, along: a }, ds));
    const grid = kept(`${wall} ${len} ${ds}`, () => { const at = new Set(); for (let a = lo + h + 0.01; a <= hi - h; a += 0.1) at.add(r2(a)); return along(at.add(Math.floor((hi - h) * 100) / 100)); });
    const at = new Set();
    for (const p of have) { if (p.wall !== wall) continue; const [a, b] = stretchOf(wall, p); for (const g of [0, 0.06]) { at.add(Math.floor((a - g - h) * 100) / 100); at.add(Math.ceil((b + g + h) * 100) / 100); } }
    return [...grid, ...along(at)];
  });
  const open = (pad) => kept(`open ${pad} ${dims}`, () => { const out = []; for (let v = pad; v <= D - pad; v += 0.2) for (let u = -hu + pad; u <= hu - pad; u += 0.2) for (const turn of [0, 90]) out.push(put({ at: [r2(u), r2(v)], turn }, dims)); return out; });
  // room to stand in front of what opens, and no set hung over a cooker or a sink
  const stood = floor.map((o) => ({ o, fp: footprint(o), boxes: pieceBoxes(o), before: opens(o) ? floorBefore(o, OPENS) : null }));
  const roomy = (q, bedside = 0.45) => {
    const fp = footprint(q);
    if (hung(arche, form, crt)) return arche !== 'screen' || !stood.some(({ o, fp: g }) => inKitchen(o.arche, o.form) && meets(grown(fp, 0.05), g));
    if (opens({ arche, form })) {
      const f = floorBefore(q, OPENS);
      if (f[0] < -hu - 0.05 || f[1] > hu + 0.05 || f[2] < -0.05 || f[3] > D + 0.05 || stood.some(({ o, fp: g }) => o.arche !== 'small' && !pulledUp(o.arche, o.form) && meets(f, g))) return false;
    }
    if (inKitchen(arche, form) && have.some((o) => o.arche === 'screen' && !o.crt && meets(grown(fp, 0.05), footprint(o)))) return false;
    // and room to get round the bed
    if (['seat', 'sofa', 'table'].includes(arche) && stood.some(({ o, fp: g }) => o.arche === 'bed' && meets(grown(fp, bedside), g))) return false;
    return pulledUp(arche, form) || !stood.some((o) => o.before && meets(fp, o.before));
  };
  // (fitsAs lets a seat tuck under a table, as a player's may. Nothing authored stands in anything: scripts/shapes/room-stage.mjs)
  const fits = (c) => {
    if (!fitsAs(c, arche, dims, form, crt)) return false;
    const mine = hung(arche, form, crt) ? [] : pieceBoxes({ ...resolveSpot(S, c, dims), form });
    return !mine.some((b) => stood.some((o) => o.boxes.some((g) => meets(b, g))));
  };
  const took = (c, k) => { note.k = k; return c; };
  // the cheapest that fits: with room round it, or failing that without. `nth` passes over that many unlike it, and
  // each `also(q)` is one more thing it has to have if anywhere has it, the first of them that somewhere does
  const best = (spots, cost, nth = 0, ...also) => {
    const all = spots.map(({ c, q }, i) => ({ c, q, i, k: cost(q) })).sort((a, b) => a.k - b.k || a.i - b.i);
    const pick = (ok) => { const seen = []; for (const x of all) { if (seen.some((o) => o.q.wall === x.q.wall && near(o.q, x.q) < 1) || !ok(x)) continue; if (seen.length === nth) return x; seen.push(x); } return null; };
    const a = also.reduce((had, ok) => had || pick((x) => roomy(x.q) && fits(x.c) && ok(x.q)), null) || pick((x) => roomy(x.q) && fits(x.c));
    if (a) return took(a.c, a.k);
    const b = pick((x) => fits(x.c));
    return b ? took(b.c, b.k + 3) : null;
  };
  // the first of a list in order of liking, each worse than the last by `step`
  const first = (spots, step = 0.2, bedside) => { const i = spots.findIndex((c) => roomy(resolveSpot(S, c, dims), bedside) && fits(c)); return i < 0 ? null : took(spots[i].wall ? spots[i] : { at: spots[i].at, turn: spots[i].turn }, i * step); };
  const bed = find((p) => p.arche === 'bed'), set = find((p) => p.arche === 'screen'), sofa = find((p) => p.arche === 'sofa'), cook = have.filter((p) => !p.spot?.on && inKitchen(p.arche, p.form));

  if (arche === 'bed') return best(walls(), (q) => 4 * glass(q) + byDoor(q, 3) + 0.4 * (D - q.v - d / 2) + 0.3 * loose(q), group?.nth || 0);
  if (arche === 'wardrobe') return best(walls(), (q) => (bed ? Math.max(0, near(bed, q) - 2.2) : byDoor(q) + 0.15 * loose(q)) + 0.15 * loose(q) + 3 * glass(q));
  if (inKitchen(arche, form)) {
    // up against what's there of it, or round the corner from it
    if (cook.length) return best(walls(), (q) => 2 * Math.max(0, cook.reduce((m, p) => Math.min(m, near(p, q) - (p.wall === q.wall ? (p.w + q.w) / 2 : 1.2)), 9)) + 3 * glass(q));
    // the first of it: where the whole run fits, or all but a unit or two, by the door and clear of the bed
    const runs = group?.run?.length ? group.run : [w];
    for (let n = runs.length; n >= 1; n--) {
      const run = Math.max(w, runs.slice(0, n).reduce((a, x) => a + x + 0.01, 0));
      const at = walls(run, [run, Math.max(d, 0.68), 2]).map((x) => ({ ...x, k: 0.3 * Math.max(0, toDoor(x.q) - run / 2 - 0.8) + (bed ? 0.5 * Math.max(0, 2.5 - near(bed, x.q)) : 0) + 3 * glass(x.q) + (runs.length - n) })).sort((x, y) => x.k - y.k);
      for (const { c, k } of at) {
        if (!fitsAs(c, 'cold', [run, Math.max(d, 0.68), 2], 'fridge', false)) continue;
        const ends = [c.along - (run - w) / 2, c.along + (run - w) / 2].map((along) => ({ wall: c.wall, along: r2(along) })).sort((x, y) => toDoor(resolveSpot(S, x, dims)) - toDoor(resolveSpot(S, y, dims)));
        for (const e of ends) if (fits(e) && roomy(resolveSpot(S, e, dims))) return took(e, k);
      }
    }
    return best(walls(), (q) => 2 + 0.3 * toDoor(q) + 3 * glass(q));
  }
  if (arche === 'screen') {
    // for the sofa if there's one down, or the one still to come, and only then for whatever else there is to sit on
    const sofas = have.filter((o) => o.arche === 'sofa'), sit = sofas.length ? null : group?.sit;
    const sits = sofas.length || sit ? sofas : have.filter((o) => o.arche === 'bench' || (o.arche === 'seat' && !pulledUp('seat', o.form)));
    return best(walls(), (q) => {
      const c = 10 * glass(q) + byDoor(q, 2.5) + (onSide(q.wall) ? 0.1 * q.v : 0.1 * D + 0.1 * Math.abs(q.u));
      if (sits.length) return c + (sits.some((o) => watches(o, q)) ? 0 : 6);
      if (sit) return c + (before(q, sit.dims[1], [2.3, 2.0, 2.7], [0, 0.4, -0.4]).some((x) => fitsAs({ at: x.at, turn: x.turn }, sit.arche, sit.dims, sit.form, false)) ? 0 : 6);
      return c + (bed && !watches(bed, q) ? 6 : 0);
    });
  }
  // in front of `t`, `gaps` off it, turned the same way
  const inFront = (t, gaps, xs) => { const [fu, fv] = facing(t.turn), su = -fv, sv = fu; return gaps.flatMap((g) => xs.map((x) => ({ at: [r2(t.u + fu * (t.d / 2 + d / 2 + g) + su * x), r2(t.v + fv * (t.d / 2 + d / 2 + g) + sv * x)], turn: quarter(t.turn) }))); };
  // (up against the bed before it's turned from the set)
  const watching = () => { const at = before(set, d, [2.3, 2.7, 2.0, 3.0], [0, 0.4, -0.4, 0.75, -0.75, 1.2, -1.2]); return first(at) || first(at, 0.2, 0.06); };
  if (arche === 'sofa') return (set && watching()) || best(walls(), (q) => byDoor(q) + 0.1 * q.v + 0.3 * glass(q) + (set ? 12 : 0));
  if (arche === 'table' && form === 'dining') return best([...open(0.6), ...walls()], (q) => (cook.length ? 0.4 * Math.max(0, Math.min(...cook.map((p) => near(p, q))) - 1.6) : 0.1 * q.v) + byDoor(q, 1.6) + (bed ? 0.5 * Math.max(0, 2.2 - near(bed, q)) : 0), 0,
    // with room for as many as will sit at it, or for one either side, clear of what opens
    ...[Math.min(6, group?.seats || 2), 2].map((n) => (q) => seatsAt(q, [0.55, 0.55]).slice(0, n).every((c) => fitsAs(c, 'seat', [0.55, 0.55, 0.9], 'chair', false) && !stood.some((o) => o.before && meets(footprint(resolveSpot(S, c, [0.55, 0.55, 0.9])), o.before)))));
  // a corner desk in a corner by the glass, its short run down the side wall
  if (arche === 'surface' && form === 'pcdesk') return best(walls(), (q) => { const [lo, hi] = span(q.wall), [a, b] = stretchOf(q.wall, q); return byDoor(q) + 0.8 * (1 - glass(q)) + (q.wall === 'front' || q.wall === 'right' ? a - lo : hi - b); });
  if (arche === 'surface' && form === 'desk') return best(walls(), (q) => byDoor(q) + 0.8 * (1 - glass(q)) + 0.2 * Math.min(2, loose(q)) + (set ? Math.max(0, 1.5 - near(set, q)) : 0));
  if (arche === 'store' || form === 'vitrine' || form === 'humidor') return best(walls(), (q) => byDoor(q, 1.5) + 2 * glass(q) + 0.5 * Math.min(2, loose(q), ...have.filter((p) => p.wall && p.wall === q.wall && !hung(p.arche, p.form, p.crt)).map((p) => Math.max(0, Math.abs(onSide(q.wall) ? p.v - q.v : p.u - q.u) - (p.w + q.w) / 2))));
  if (arche === 'bench' && form === 'bench') return first(have.filter((p) => p.arche === 'table' && p.form === 'dining').flatMap((t) => seatsAt(t, dims)), 0.02);
  if (arche === 'seat') {
    if (pulledUp(arche, form)) {
      const table = have.filter((p) => p.arche === 'table' && p.form === 'dining').flatMap((t) => seatsAt(t, dims)), desk = have.find((p) => (p.form === 'desk' && p.wall) || p.form === 'pcdesk');
      // (a corner desk's chair goes in the crook of it, which is clear floor inside the square it takes)
      const at = desk ? inFront(desk, desk.form === 'pcdesk' ? [-1, -0.9, -0.8, -0.7, -0.5, -0.3, 0.02] : [0.02, 0.1], desk.form === 'pcdesk' ? [0, 0.3, -0.3, 0.5, -0.5] : [0]).map((c) => ({ ...c, turn: quarter(c.turn + 180) })) : [];
      const to = first(form === 'office' ? [...at, ...table] : [...table, ...at], 0.02);
      if (to) return to;
    }
    // beside the sofa, looking the same way, or at the set on its own
    const by = set && first(before(set, d, sofa ? [2.3, 2.0, 2.6, 1.7] : [2.0, 2.3, 1.7, 2.7], sofa ? [1.5, -1.5, 1.7, -1.7, 1.9, -1.9, 2.1, -2.1] : [0, 0.75, -0.75, 1.4, -1.4]), 0.05);
    return by || best(walls(), (q) => 1 + byDoor(q) + (sofa ? 0.3 * near(sofa, q) : 0.1 * q.v) + 0.3 * (1 - glass(q)));
  }
  if (arche === 'table') {
    const chair = sofa || find((p) => p.arche === 'bench' || (p.arche === 'seat' && !pulledUp('seat', p.form)));
    const at = chair && first(inFront(chair, [0.45, 0.4, 0.35, 0.3], [0, 0.3, -0.3, 0.6, -0.6]), 0.05);
    if (at) return at;
    // no floor before it: beside it as an end table, or by the bed
    const by = chair || bed;
    return by ? best([...walls(), ...open(0.3)], (q) => 1 + near(by, q) + byDoor(q)) : null;
  }
  return null;
}

// ── the whole flat ──────────────────────────────────────────────────────────────────────────────
// What goes down together, and the orders that are tried. What's in no group goes after, in the order of REST.
const GROUPS = {
  bed: (p) => p.arche === 'bed', wardrobe: (p) => p.arche === 'wardrobe',
  kitchen: (p) => inKitchen(p.arche, p.form), set: (p) => p.arche === 'screen' || p.arche === 'sofa' || p.arche === 'deck',
};
const ORDERS = [['bed', 'wardrobe', 'kitchen', 'set'], ['bed', 'kitchen', 'set', 'wardrobe'], ['bed', 'set', 'kitchen', 'wardrobe'], ['bed', 'set', 'wardrobe', 'kitchen'], ['bed', 'wardrobe', 'set', 'kitchen'], ['bed', 'kitchen', 'wardrobe', 'set'], ['set', 'bed', 'kitchen', 'wardrobe']];
const WITHIN = ['cold', 'sink', 'hob', 'surface', 'screen', 'deck', 'sofa'];
const REST = ['fireplace', 'cabinet', 'dining', 'surface', 'store', 'bench', 'seat', 'table', 'top', 'hob', 'small', 'prop'];
const rest = (p) => { const i = REST.indexOf(p.arche === 'table' && p.form === 'dining' ? 'dining' : p.arche); return i < 0 ? REST.length : i; };
const BEDS = 3;          // how many places for the bed are tried
const NOWHERE = 40;      // what a piece with no place at all costs, against metres
// what placeSpot's own rules found for a piece homeSpot had no place for costs this, if homeSpot is meant to know
const LEFTOVER = 10, KNOWN = new Set(['bed', 'wardrobe', 'cold', 'sink', 'screen', 'sofa', 'store', 'seat', 'table']);

// Whether you can walk from the front door to every other way through the laid-out room `L` and every seat in it
export function walkable(L) {
  const S = L.spec, hu = S.w / 2;
  const at = waysIn(L.spec).map((x) => { const m = (x.a + x.b) / 2; return { main: x.main, p: x.wall === 'front' ? roomNearFree(L, m, 0.5, 1.2) : x.wall === 'back' ? roomNearFree(L, m, S.d - 0.5, 1.2) : roomNearFree(L, x.wall === 'left' ? 0.5 - hu : hu - 0.5, m, 1.2) }; });
  const from = (at.find((x) => x.main) || at[0])?.p;
  if (!at.length) return true;
  return !!from && at.every((x) => x.p && (x.p === from || !!roomPath(L, from, x.p))) && L.seats.every((s) => { const to = seatApproach(L, s, 1.8); return !!to && !!roomPath(L, from, to); });
}

// `down` is what's in the room already and `free` what isn't, each a layRows look with its id. `clear(piece, spot)` says a
// spot isn't one a player's own piece stands in. Back comes [{ id, spot }], in the order they go down.
export function layHome(S, down, free, { clear = () => true } = {}) {
  const has = (g) => free.some(GROUPS[g]), seen = new Set(), done = new Map(), memo = new Map();
  let won = null, any = null;
  const others = free.filter((p) => !Object.values(GROUPS).some((f) => f(p))).sort((a, b) => rest(a) - rest(b) || a.id.localeCompare(b.id));
  for (const o of ORDERS) {
    const order = o.filter(has), key = order.join();
    if (seen.has(key)) continue;
    seen.add(key);
    const list = [...order.flatMap((g) => free.filter(GROUPS[g]).sort((a, b) => WITHIN.indexOf(a.arche) - WITHIN.indexOf(b.arche) || a.id.localeCompare(b.id))), ...others];
    for (let nth = 0; nth < (has('bed') ? BEDS : 1); nth++) {
      // what goes down first is the same in most of the orders, so each beginning is worked out once
      let at = { k: 0, pieces: down, spots: [] }, key = String(nth);
      for (let i = 0; i < list.length; i++) {
        const p = list[i], had = done.get(key += `|${p.id}`);
        if (had) { at = had; continue; }
        // already dearer than one you can walk round
        if (won && at.k >= won.k) break;
        let k = at.k;
        const pieces = at.pieces, left = list.slice(i), note = {}, kitchen = GROUPS.kitchen(p);
        const group = p.arche === 'bed' ? { memo, nth } : kitchen ? { memo, run: left.filter(GROUPS.kitchen).map((x) => x.dims[0]) }
          : p.arche === 'screen' ? { memo, sit: left.find((x) => x.arche === 'sofa') || left.find((x) => x.arche === 'bench' || (x.arche === 'seat' && !pulledUp(x.arche, x.form))) || null } : { memo, seats: left.filter((x) => pulledUp(x.arche, x.form)).length };
        const put = (ps) => placeSpot(S, ps, p.arche, p.dims, { crt: p.crt, form: p.form, bases: true, group, note });
        let spot = put(pieces);
        if (spot && !clear(p, spot)) { k += 1; spot = put([...pieces, ...(clear.pieces || [])]) || spot; }
        k += spot ? note.k ?? (KNOWN.has(p.arche) && !spot.on ? LEFTOVER : 0) : NOWHERE;
        const down1 = { id: p.id, spot: spot || { at: [0, r2(S.d / 2)], turn: 0 } };
        done.set(key, at = { k, spots: [...at.spots, down1], pieces: [...pieces, { ...p, spot: down1.spot }] });
      }
      // the cheapest you can walk round; the cheapest at all, if none is
      if (at.spots.length < list.length || (won && at.k >= won.k)) continue;
      if (walkable(roomLayout(S, at.pieces))) won = at; else if (!any || at.k < any.k) any = at;
    }
  }
  return (won || any).spots;
}
