// ITEM RECIPES: a carried thing's model as data. Each part is one call the hand-written builders in
// client/game/js/panels/gl/item-models.js make (a lathe profile, a box, a cylinder, an ellipsoid, a
// rod), so a recipe is drawn by the same primitives and in the same house style as the bat and the
// helmet. The Item Forge (tools/modelshop/item-forge.html) has a local model write these from a dev's
// description; content/item_models/<id>.json holds them; scripts/shapes/bake-item-models.mjs bakes
// them into client/shared/item-recipes.js.
//
// Metres, standing on the floor at the origin, front toward +z, as every item model is. The size the
// studio frames by is worked out from the parts, never stated, and `cleanRecipe` sets the thing on the
// floor and centres it, so a recipe can't lie about either.
//
// Shared by the browser and Node: no imports, no DOM.

export const RECIPE_OPS = ['turned', 'box', 'cylinder', 'ellipsoid', 'rod'];
// the names a recipe may use for a material, and the ballpark-mesh MAT each draws with
export const RECIPE_MATS = { matte: 13, metal: 6, gloss: 4, satin: 5, leather: 3, cloth: 1, glow: 7 };
export const RECIPE_LIMITS = { parts: 48, profile: 16, reach: 1.5, minSize: 0.0005 };

const HEX = /^#[0-9a-fA-F]{6}$/;
const ID = /^[a-z][a-z0-9_]{1,47}$/;
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const vec = (v, n = 3) => Array.isArray(v) && v.length === n && v.every(num);
const clampR = (v) => Math.max(-RECIPE_LIMITS.reach, Math.min(RECIPE_LIMITS.reach, v));

/** The model id an item file uses: item_grandads_wrench draws content/item_models/grandads_wrench.json. */
export const modelIdOfItem = (itemId) => String(itemId || '').replace(/^item_/, '');
export const itemModelFileName = (id) => `${id}.json`;

/** Check one recipe. Returns { errors, warnings }; a recipe with errors isn't drawn or baked. */
export function validateRecipe(r, where = 'recipe') {
  const errors = [], warnings = [], at = (i, m) => errors.push(`${where}: part ${i}: ${m}`);
  if (!r || typeof r !== 'object') return { errors: [`${where}: not an object`], warnings };
  if (!ID.test(r.id || '')) errors.push(`${where}: id must be lower_snake, 2 to 48 characters`);
  if (!Array.isArray(r.parts) || !r.parts.length) { errors.push(`${where}: no parts`); return { errors, warnings }; }
  if (r.parts.length > RECIPE_LIMITS.parts) errors.push(`${where}: ${r.parts.length} parts, the most is ${RECIPE_LIMITS.parts}`);
  r.parts.forEach((p, i) => {
    if (!p || !RECIPE_OPS.includes(p.op)) return at(i, `op must be one of ${RECIPE_OPS.join(', ')}`);
    if (!HEX.test(p.col || '')) at(i, 'col must be a #rrggbb colour');
    if (p.mat != null && !(p.mat in RECIPE_MATS)) at(i, `mat must be one of ${Object.keys(RECIPE_MATS).join(', ')}`);
    const pos = (k) => { if (!vec(p[k])) at(i, `${k} must be [x, y, z]`); };
    const size = (v, k) => { if (!num(v) || v < RECIPE_LIMITS.minSize) at(i, `${k} must be a size of at least ${RECIPE_LIMITS.minSize} m`); };
    if (p.op === 'turned') {
      if (p.at != null) pos('at');
      const pr = p.profile;
      if (!Array.isArray(pr) || pr.length < 2 || pr.length > RECIPE_LIMITS.profile || !pr.every((q) => vec(q, 2) && q[1] >= 0)) {
        at(i, `profile must be 2 to ${RECIPE_LIMITS.profile} [y, r] pairs with r >= 0`);
      } else if (pr.some((q, k) => k && q[0] < pr[k - 1][0])) at(i, 'profile must run bottom to top (y never falling)');
    } else if (p.op === 'box') {
      pos('c');
      if (!vec(p.hs)) at(i, 'hs must be [half x, half y, half z]'); else p.hs.forEach((v, k) => size(v, 'hs[' + k + ']'));
      if (p.yaw != null && !num(p.yaw)) at(i, 'yaw must be degrees');
    } else if (p.op === 'cylinder') {
      pos('base'); size(p.h, 'h'); size(p.r, 'r');
    } else if (p.op === 'ellipsoid') {
      pos('c');
      if (!vec(p.r)) at(i, 'r must be [rx, ry, rz]'); else p.r.forEach((v, k) => size(v, 'r[' + k + ']'));
    } else if (p.op === 'rod') {
      pos('a'); pos('b'); size(p.r, 'r');
    }
  });
  if (!errors.length) {
    const [x0, y0, z0, x1, y1, z1] = recipeBounds(r);
    const big = Math.max(x1 - x0, y1 - y0, z1 - z0);
    if (big > 2.5) warnings.push(`${where}: ${big.toFixed(2)} m across, which is furniture, not a carried thing`);
    if (big < 0.01) warnings.push(`${where}: under a centimetre across`);
  }
  return { errors, warnings };
}

// One part's box: [x0, y0, z0, x1, y1, z1]. A turned part and a box with a yaw are bounded by their
// radius round the axis, which is a little loose and never too tight.
function partBounds(p) {
  if (p.op === 'turned') {
    const [ax, ay, az] = p.at || [0, 0, 0], R = Math.max(...p.profile.map((q) => q[1]));
    return [ax - R, ay + p.profile[0][0], az - R, ax + R, ay + p.profile[p.profile.length - 1][0], az + R];
  }
  if (p.op === 'box') {
    const [cx, cy, cz] = p.c, [hx, hy, hz] = p.hs, t = ((p.yaw || 0) * Math.PI) / 180;
    const ex = Math.abs(Math.cos(t)) * hx + Math.abs(Math.sin(t)) * hz, ez = Math.abs(Math.sin(t)) * hx + Math.abs(Math.cos(t)) * hz;
    return [cx - ex, cy - hy, cz - ez, cx + ex, cy + hy, cz + ez];
  }
  if (p.op === 'cylinder') { const [x, y, z] = p.base; return [x - p.r, y, z - p.r, x + p.r, y + p.h, z + p.r]; }
  if (p.op === 'ellipsoid') { const [x, y, z] = p.c, [a, b, c] = p.r; return [x - a, y - b, z - c, x + a, y + b, z + c]; }
  const { a, b, r } = p;
  return [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r, Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r];
}

export function recipeBounds(r) {
  const o = [Infinity, Infinity, Infinity, -Infinity, -Infinity, -Infinity];
  for (const p of r.parts) {
    const q = partBounds(p);
    for (let k = 0; k < 3; k++) { o[k] = Math.min(o[k], q[k]); o[k + 3] = Math.max(o[k + 3], q[k + 3]); }
  }
  return o;
}

/** The size the card studio frames an item by: [half width, height, half depth, base]. */
export function recipeSize(r) {
  const [x0, y0, z0, x1, y1, z1] = recipeBounds(r);
  return [Math.max(Math.abs(x0), Math.abs(x1), 0.01), Math.max(y1, 0.01), Math.max(Math.abs(z0), Math.abs(z1), 0.01), Math.max(0, y0)];
}

const round = (v) => Math.round(v * 10000) / 10000;
const roundAll = (v) => (Array.isArray(v) ? v.map(roundAll) : num(v) ? round(v) : v);

/**
 * A model's draft made fit to keep: only the known keys of each part, every position pulled inside
 * the reach, then the whole thing moved so it stands on the floor centred over the origin, and the
 * numbers rounded to a tenth of a millimetre. Run before validating; it never invents a part.
 */
export function cleanRecipe(r) {
  const KEYS = { turned: ['at', 'profile'], box: ['c', 'hs', 'yaw'], cylinder: ['base', 'h', 'r'], ellipsoid: ['c', 'r'], rod: ['a', 'b', 'r'] };
  const parts = (Array.isArray(r?.parts) ? r.parts : []).filter((p) => p && KEYS[p.op]).slice(0, RECIPE_LIMITS.parts).map((p) => {
    const q = { op: p.op, col: String(p.col || '#808080').slice(0, 7).toLowerCase(), mat: p.mat in RECIPE_MATS ? p.mat : 'matte' };
    for (const k of KEYS[p.op]) if (p[k] != null) q[k] = p[k];
    for (const k of ['at', 'c', 'base', 'a', 'b']) if (vec(q[k])) q[k] = q[k].map(clampR);
    if (q.op === 'turned' && Array.isArray(q.profile)) q.profile = q.profile.filter((x) => vec(x, 2)).map(([y, rr]) => [clampR(y), Math.max(0, Math.min(rr, 1))]).sort((m, n) => m[0] - n[0]);
    if (p.note) q.note = String(p.note).slice(0, 80);
    return q;
  });
  const out = { id: String(r?.id || ''), parts };
  if (r?.name) out.name = String(r.name);
  // (the parts alone decide whether it can be placed; a bad id is reported later, not a reason to leave it floating)
  if (validateRecipe({ ...out, id: 'ok' }).errors.length) return { ...out, parts: out.parts.map((p) => roundAll(p)) };
  const [x0, y0, z0, x1, , z1] = recipeBounds(out), dx = -(x0 + x1) / 2, dy = -y0, dz = -(z0 + z1) / 2;
  const mv = (v) => [v[0] + dx, v[1] + dy, v[2] + dz];
  for (const p of parts) {
    if (p.op === 'turned') p.at = mv(p.at || [0, 0, 0]);
    for (const k of ['c', 'base', 'a', 'b']) if (p[k]) p[k] = mv(p[k]);
  }
  out.parts = parts.map((p) => { const q = {}; for (const k of Object.keys(p)) q[k] = roundAll(p[k]); return q; });
  return out;
}
