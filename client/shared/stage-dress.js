// THOMAS · STAGE DRESSING. What a set looks like scene by scene: the environment a volume stage's cyc is
// showing, and the props standing on its floor. A script's SCENE, PROP and STRIKE lines (bsm-format.md),
// a beat's `dress` in a sequence, and the server's record of what's on a broadcast's stage all come
// down to one `dress` object, and dressSet turns a set and a dress into the set as it's drawn.
//
//   dress = { scene: 'beach', time: 'dusk', weather: '', props: { t1: { kind: 'table', at: 'mc', keep: false } } }
//
// Pure, and shared by the server, the TV's 3-D stage and the Broadcast Studio. It never reads a piece's
// drawing code: a piece is a row of fields, and every piece draws from its own defaults for any it isn't
// given, so `makeOf` (the Studio's SET_PIECES[kind].make) is optional and only fills in a facing.
// ⚠ A piece an environment or a prop adds carries `env: true` or `pid`, and dressSet takes every such
// piece out before it puts the new ones in, so the set's own pieces are never touched.

// ── Environments ───────────────────────────────────────────────────────────────────────────────
// What the cyc shows, as pieces laid out on the room it's in (w across, d deep, h high, the cyc at the
// back). `floor` is the colour the floor takes so the join to the backing doesn't show. Each is built
// from pieces the set kit already has; the cyc stays behind them and shows only where nothing is.
const sky = (r, o = {}) => ({ type: 'sky_backdrop', at: [0, r.d - 0.35], yaw: 180, w: r.w - 0.4, h: r.h - 0.2, sea: 0, hills: 1, sun: 0.5, headland: 0, seed: 3, ...o });
const back = (r) => r.d - 0.35;
export const ENVIRONMENTS = Object.freeze({
  green: { label: 'Bare green screen', floor: null, pieces: () => [] },
  beach: {
    label: 'A beach', floor: '#d8c49a',
    pieces: (r) => [
      sky(r, { sea: 1, hills: 0, sun: 0.75, headland: 1 }),
      { type: 'palm_tree', at: [r.w / 2 - 2, back(r) - 1.4], h: 5, bend: 0.9, yaw: 120, seed: 2 },
      { type: 'palm_tree', at: [-r.w / 2 + 1.6, back(r) - 1], h: 4.4, bend: 0.6, yaw: 60, seed: 5 },
      { type: 'rocks', at: [-r.w / 2 + 2.6, back(r) - 0.8], w: 1.6, seed: 2 },
      { type: 'lifeguard_tower', at: [r.w / 2 - 3.8, back(r) - 2.2], yaw: 200 },
      { type: 'beach_umbrella', at: [-2.6, r.d * 0.62], tilt: 10, yaw: 170, colour: '#e83a3a' },
      { type: 'beach_towel', at: [-2.1, r.d * 0.56], yaw: 175, colour: '#2a8ad0' },
    ],
  },
  desert: {
    label: 'Open desert', floor: '#c9a26a',
    pieces: (r) => [
      sky(r, { hills: 1, sun: 0.9, seed: 8, colour: '#e8b878' }),
      { type: 'rocks', at: [-r.w / 2 + 2, back(r) - 1], w: 2.2, seed: 4, colour: '#a2683a' },
      { type: 'rocks', at: [r.w / 2 - 2.4, back(r) - 1.6], w: 1.4, seed: 7, colour: '#9a6034' },
      { type: 'rocks', at: [1.4, back(r) - 0.6], w: 0.9, seed: 9, colour: '#a46a3c' },
    ],
  },
  forest: {
    label: 'The edge of a forest', floor: '#3c5a2c',
    pieces: (r) => [
      sky(r, { hills: 1, sun: 0.35, seed: 6 }),
      ...[-0.42, -0.27, -0.1, 0.08, 0.24, 0.4].map((k, i) => ({ type: 'tree', at: [k * r.w, back(r) - 0.6 - (i % 2) * 0.9], h: 4.2 + (i % 3) * 0.6, seed: i + 2 })),
      { type: 'bush', at: [-r.w * 0.33, back(r) - 2.1], w: 1.4, h: 0.9, seed: 3 },
      { type: 'bush', at: [r.w * 0.3, back(r) - 2.4], w: 1.1, h: 0.8, seed: 5 },
    ],
  },
  park: {
    label: 'A city park', floor: '#4a7a34',
    pieces: (r) => [
      sky(r, { hills: 0, sun: 0.55, seed: 2 }),
      { type: 'tree', at: [-r.w / 2 + 2, back(r) - 1.2], h: 4.6, seed: 4 },
      { type: 'tree', at: [r.w / 2 - 2.2, back(r) - 0.9], h: 4, seed: 9 },
      { type: 'garden_path', at: [0, r.d * 0.5], yaw: 0, w: 1.6, depth: r.d },
      { type: 'park_bench', at: [r.w * 0.22, back(r) - 2], yaw: 180 },
      { type: 'lamp_post', at: [-r.w * 0.18, back(r) - 2.2], h: 3.4 },
      { type: 'flower_bed', at: [-r.w * 0.3, back(r) - 3], yaw: 180, w: 2.4, seed: 2 },
    ],
  },
  city_street: {
    label: 'A city street at night', floor: '#2a2c30',
    pieces: (r) => [
      { type: 'skyline', at: [0, r.d - 0.3], yaw: 180, w: r.w - 0.4, h: r.h - 1.2, y: 1.2, seed: 5 },
      { type: 'facade', at: [-r.w * 0.27, back(r) - 0.8], yaw: 180, w: r.w * 0.4, floors: 2, shop: 1, lit: 0.5, seed: 3 },
      { type: 'facade', at: [r.w * 0.27, back(r) - 0.8], yaw: 180, w: r.w * 0.4, floors: 2, shop: 1, lit: 0.3, seed: 8, colour: '#3a4a5a' },
      { type: 'street', at: [0, r.d * 0.45], yaw: 90, w: 4, depth: r.w, walk: 1.6, wet: 0.7 },
      { type: 'street_lamp', at: [-r.w * 0.36, back(r) - 2.2], yaw: 180, h: 4.4 },
      { type: 'street_lamp', at: [r.w * 0.36, back(r) - 2.2], yaw: 180, h: 4.4 },
      { type: 'dumpster', at: [r.w * 0.14, back(r) - 1.9], yaw: 190 },
    ],
  },
  coldwater: {
    label: 'Coldwater from a rooftop, at night', floor: '#3a3c40',
    pieces: (r) => [{ type: 'cw_skyline', at: [0, r.d - 0.3], yaw: 180, w: r.w - 0.2, h: r.h - 0.3, depth: 3.2, horizon: 1.4, seed: 4 }],
  },
  office: {
    label: 'An open-plan office', floor: '#4a4a52',
    pieces: (r) => [
      { type: 'wall', at: [0, r.d - 0.4], yaw: 180, w: r.w - 0.4, h: Math.min(3.2, r.h), door: '', window: '', colour: '#c8c0a8' },
      { type: 'blinds_window', at: [-r.w * 0.22, r.d - 0.48], yaw: 180, w: 2, h: 1.6, y: 0.9, shut: 0.35 },
      { type: 'blinds_window', at: [r.w * 0.22, r.d - 0.48], yaw: 180, w: 2, h: 1.6, y: 0.9, shut: 0.5 },
      { type: 'filing_cabinet', at: [r.w / 2 - 1.2, r.d - 0.9], yaw: 180, n: 2 },
      { type: 'office_desk', at: [-r.w / 2 + 1.6, r.d - 1.6], yaw: 160 },
      { type: 'strip_light', at: [0, r.d * 0.55], n: 4, depth: r.d * 0.8, y: Math.min(3.1, r.h - 0.1), yaw: 0, dead: 1 },
    ],
  },
  space: {
    label: 'Deep space', floor: '#14161c',
    pieces: (r) => [{ type: 'starfield', at: [0, r.d - 0.3], yaw: 180, w: r.w - 0.2, h: r.h - 0.2, y: 0.1, seed: 11, galaxy: 2.6 }],
  },
});
export const environmentOf = (id) => ENVIRONMENTS[String(id || '').toLowerCase()] || null;

// ── Spots ──────────────────────────────────────────────────────────────────────────────────────
// Nine named places on a set's floor, so a writer puts a prop somewhere without coordinates: front,
// middle and back by left, centre and right ('fl' … 'br'). A set can give its own (`spots`).
export const SPOT_NAMES = ['fl', 'fc', 'fr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];
export function spotsOf(set) {
  if (set?.spots) return set.spots;
  const w = set?.room?.w || 10, d = set?.room?.d || 8, out = {};
  const across = { l: -w * 0.28, c: 0, r: w * 0.28 }, deep = { f: d * 0.38, m: d * 0.56, b: d * 0.74 };
  for (const name of SPOT_NAMES) out[name] = [+across[name[1]].toFixed(2), +deep[name[0]].toFixed(2)];
  return out;
}
// Where a prop's `at` is: a spot, a mark, or [u, v]. Null if the set has none of them.
export function placeOf(set, at) {
  if (Array.isArray(at)) return at;
  const k = String(at || 'mc');
  const s = spotsOf(set)[k.toLowerCase()];
  if (s) return s;
  const m = set?.marks?.[k];
  return m ? [m.at[0], m.at[1] + 0.9] : null;
}

// ── Applying a dress ───────────────────────────────────────────────────────────────────────────
// A change from a script line laid over the dress so far: { scene, time, weather } loads an
// environment and strikes the props not kept; { prop: { id, kind, at, keep } } adds or moves one;
// { strike: id | 'all' } takes props off.
export function applyDress(dress = {}, change = {}) {
  const out = { ...dress, props: { ...(dress.props || {}) } };
  if (change.scene) {
    out.scene = String(change.scene).toLowerCase();
    out.time = change.time || '';
    out.weather = change.weather || '';
    for (const [id, p] of Object.entries(out.props)) if (!p.keep) delete out.props[id];
  }
  if (change.prop?.id) out.props[change.prop.id] = { kind: change.prop.kind, at: change.prop.at || 'mc', ...(change.prop.keep ? { keep: true } : {}), ...(change.prop.yaw != null ? { yaw: change.prop.yaw } : {}) };
  if (change.strike) { if (change.strike === 'all') out.props = {}; else delete out.props[change.strike]; }
  return out;
}
// The set as it's drawn with `dress` on it. `makeOf(kind)` gives a piece's defaults (optional).
export function dressSet(set, dress, makeOf = null) {
  if (!set || !dress) return set;
  const room = { w: set.room?.w || 10, d: set.room?.d || 8, h: set.room?.h || 4 };
  const env = environmentOf(dress.scene);
  const scenery = env ? env.pieces(room).map((p) => ({ ...p, env: true })) : [];
  // with a place loaded the green screen shows the place, so the cyc gives way to it
  const own = (set.pieces || []).filter((p) => !p.env && !p.pid && !(scenery.length && p.type === 'cyc'));
  const props = [];
  for (const [pid, p] of Object.entries(dress.props || {})) {
    const at = placeOf(set, p.at);
    if (!at || !p.kind) continue;
    const make = (makeOf && makeOf(p.kind)) || {};
    props.push({ ...make, type: p.kind, at: [at[0], at[1]], ...(p.yaw != null ? { yaw: p.yaw } : {}), pid });
  }
  const palette = env?.floor ? { ...(set.palette || {}), floor: env.floor } : (set.palette || {});
  return { ...set, palette, pieces: [...own, ...scenery, ...props], dress };
}
// The dress a sequence has reached by beat `i`: each beat's `dress` is a list of changes, in order.
export function dressAt(beats = [], i = beats.length - 1) {
  let d = {};
  for (let k = 0; k <= i && k < beats.length; k++) for (const c of beats[k]?.dress || []) d = applyDress(d, c);
  return d;
}
// Where a camera aims on a prop: the middle of it, about table height unless it says.
export function propPoint(set, pid) {
  const p = (set?.pieces || []).find((x) => x.pid === pid);
  if (!p) return null;
  const h = Number.isFinite(+p.aim) ? +p.aim : Number.isFinite(+p.h) ? Math.min(2.2, +p.h * 0.6) : 0.8;
  return [p.at[0], h, p.at[1]];
}

// What's wrong with a dressing change, as sentences, for the compiler's checks and the Studio.
export function checkDress(set, change, kinds = null) {
  const out = [];
  if (change.scene && !environmentOf(change.scene)) out.push(`no environment called ${change.scene} (there's ${Object.keys(ENVIRONMENTS).join(', ')})`);
  if (change.prop) {
    if (kinds && !kinds.includes(change.prop.kind)) out.push(`no prop called ${change.prop.kind}`);
    if (set && !placeOf(set, change.prop.at)) out.push(`${set.id} has no spot or mark ${change.prop.at} (spots are ${SPOT_NAMES.join(' ')})`);
  }
  return out;
}
