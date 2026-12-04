// THE ITEM FORGE'S SERVER SIDE: a dev's name and description in, a model recipe and an item file out.
//
// A local model (Ollama, http://127.0.0.1:11434) reads the description and answers in one JSON object held to a
// schema: what the thing is (its class, size and condition) and how to build it from our primitives (the parts
// of a recipe, client/shared/item-recipe.js). It never writes a number the game balances on. Weight, value,
// damage and what food restores come from the tables below, by class, size and condition, so a description
// can't talk its way into a better weapon. The description itself is the item's text, word for word.
//
//   FORGE_MODEL=qwen2.5-coder:7b   the model to ask (default below)
//   OLLAMA_URL=http://127.0.0.1:11434
//
// Local only, like the rest of the Modelshop. Saving writes content/item_models/<id>.json and
// content/items/item_<id>.json and re-bakes client/shared/item-recipes.js; `npm run content:import` puts the
// item in the local database.
import { writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { cleanRecipe, validateRecipe, recipeBounds, RECIPE_OPS, RECIPE_MATS, RECIPE_LIMITS, itemModelFileName } from '../../client/shared/item-recipe.js';
import { bakeItemModels, renderModule, SRC as MODEL_DIR, OUT as BAKE_OUT } from '../../scripts/shapes/bake-item-models.mjs';
import { canonicalJson } from '../../scripts/content/lib.mjs';

const OLLAMA = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
export const DEFAULT_MODEL = process.env.FORGE_MODEL || 'qwen2.5-coder:7b';

export const CLASSES = ['blunt_weapon', 'edged_weapon', 'food', 'drink', 'tool', 'trinket'];
export const SIZES = ['tiny', 'small', 'medium', 'large'];
export const CONDITIONS = ['ruined', 'worn', 'sound', 'fine'];

// ── the numbers, by class and size; the model only picks the row ─────────────────────────────────
// Read off the shipped items: the bat is a medium club (3-9, 900 g, 135), the combat knife a medium blade
// (4-8, 300 g, 165), a sausage a small food (18 hunger), a flask a medium drink (30 thirst).
const T = {
  blunt_weapon: { weight: [200, 450, 900, 1800], value: [25, 60, 130, 200], dmg: [[1, 3], [2, 6], [3, 9], [4, 12]] },
  edged_weapon: { weight: [80, 200, 350, 1200], value: [30, 80, 160, 240], dmg: [[1, 4], [2, 6], [4, 8], [5, 10]] },
  food: { weight: [60, 180, 350, 600], value: [3, 7, 14, 26], hunger: [6, 14, 24, 36] },
  drink: { weight: [200, 330, 500, 900], value: [2, 4, 7, 12], thirst: [10, 20, 30, 45] },
  tool: { weight: [60, 250, 800, 2000], value: [10, 35, 80, 150] },
  trinket: { weight: [20, 120, 400, 1200], value: [5, 15, 40, 90] },
};
const COND_VALUE = { ruined: 0.4, worn: 0.8, sound: 1, fine: 1.6 };
const COND_DMG = { ruined: -1, worn: 0, sound: 0, fine: 1 };

/** The item file for a forged thing: the dev's words and the table's numbers. */
export function itemFromFacts({ id, name, description }, facts) {
  const cls = CLASSES.includes(facts.class) ? facts.class : 'trinket';
  const s = Math.max(0, SIZES.indexOf(facts.size)), cond = CONDITIONS.includes(facts.condition) ? facts.condition : 'worn';
  const t = T[cls];
  const tags = { description: String(description || '').trim() };
  let type = 'misc';
  if (cls === 'blunt_weapon' || cls === 'edged_weapon') {
    const [lo, hi] = t.dmg[s], d = COND_DMG[cond];
    Object.assign(tags, {
      weapon: true, slot: 'weapon_hand',
      damage: { min: Math.max(1, lo + Math.min(0, d)), max: Math.max(lo + 1, hi + d) },
      damage_type: cls === 'blunt_weapon' ? 'kinetic' : 'edged',
      weapon_skill: cls === 'blunt_weapon' ? 'clubs' : 'blades',
    });
    type = 'weapon';
  } else if (cls === 'food') {
    Object.assign(tags, { consumable: true, stackable: true, restore_hunger: Math.round(t.hunger[s] * (cond === 'ruined' ? 0.5 : 1)) });
    type = 'consumable';
  } else if (cls === 'drink') {
    Object.assign(tags, { consumable: true, hydrating: true, restore_thirst: t.thirst[s] });
    type = 'drink';
  } else if (cls === 'tool') type = 'tool';
  if ((cls === 'food' || cls === 'drink') && facts.use_message) tags.use_message = String(facts.use_message).trim().slice(0, 200);
  return {
    description: null, flags: {}, id: `item_${id}`, name: String(name || '').trim(), tags, type,
    value: Math.max(1, Math.round(t.value[s] * COND_VALUE[cond])), weight: t.weight[s],
  };
}

/** Problems with an item file the forge is about to write, in the words content:lint would use. */
export function checkItem(item) {
  const out = [], d = item.tags?.description || '';
  if (!item.name) out.push('the item needs a name');
  if (!d) out.push('the item needs a description');
  if (d.length > 300) out.push(`the description is ${d.length} characters; the most is 300 (docs/items.md)`);
  if (/—/.test(d + item.name + (item.tags?.use_message || ''))) out.push('no em dashes in player-facing text');
  if (item.name && item.name !== item.name.toLowerCase() && /^[A-Z][a-z]/.test(item.name) && !/\s[A-Z]/.test(item.name)) out.push('item names are prose-case (docs/items.md)');
  return out;
}

// ── asking the model ─────────────────────────────────────────────────────────────────────────────
const n = { type: 'number' }, v3 = { type: 'array', items: n, minItems: 3, maxItems: 3 };
// One loose part shape rather than one per op: a grammar from a oneOf is slow and small models drift in it.
// An ellipsoid's three radii come back as `radii` so `r` can stay a single number for the rest.
const SCHEMA = {
  type: 'object',
  properties: {
    class: { type: 'string', enum: CLASSES },
    size: { type: 'string', enum: SIZES },
    condition: { type: 'string', enum: CONDITIONS },
    use_message: { type: 'string' },
    parts: {
      type: 'array', minItems: 1, maxItems: 24,
      items: {
        type: 'object',
        properties: {
          note: { type: 'string' }, op: { type: 'string', enum: RECIPE_OPS }, col: { type: 'string' }, mat: { type: 'string', enum: Object.keys(RECIPE_MATS) },
          at: v3, profile: { type: 'array', items: { type: 'array', items: n, minItems: 2, maxItems: 2 } },
          c: v3, hs: v3, yaw: n, base: v3, h: n, r: n, radii: v3, a: v3, b: v3,
        },
        required: ['note', 'op', 'col', 'mat'],
      },
    },
  },
  required: ['class', 'size', 'condition', 'parts'],
};

// Two of the hand-written models as recipes, so the model sees our proportions and how parts meet.
const EXAMPLES = [
  {
    ask: 'aluminum bat: A dented aluminum baseball bat, taped at the grip with something dark and flaking.',
    answer: { class: 'blunt_weapon', size: 'medium', condition: 'worn', use_message: '', parts: [
      { note: 'knob and taped grip', op: 'turned', col: '#1c1c20', mat: 'matte', at: [0, 0, 0], profile: [[0, 0.001], [0.004, 0.026], [0.014, 0.026], [0.02, 0.014], [0.28, 0.0135]] },
      { note: 'taper and barrel', op: 'turned', col: '#c8ccd2', mat: 'metal', at: [0, 0, 0], profile: [[0.28, 0.0135], [0.42, 0.016], [0.58, 0.03], [0.62, 0.0335], [0.82, 0.0335], [0.835, 0.03], [0.84, 0.001]] },
      { note: 'paint band, half worn off', op: 'turned', col: '#b8342a', mat: 'matte', at: [0, 0, 0], profile: [[0.66, 0.0338], [0.7, 0.0338]] },
    ] },
  },
  {
    ask: 'soylent pouch: A soft foil pouch of beige slurry with a screw spout. It tastes of nothing on purpose.',
    answer: { class: 'food', size: 'small', condition: 'sound', use_message: 'You suck the pouch flat. Nothing happens in your mouth, and then you are less hungry.', parts: [
      { note: 'the soft pouch', op: 'ellipsoid', col: '#e8e2d0', mat: 'satin', c: [0, 0.08, 0], radii: [0.065, 0.08, 0.022] },
      { note: 'printed label', op: 'box', col: '#3a8a5a', mat: 'matte', c: [0, 0.08, 0.021], hs: [0.04, 0.03, 0.002], yaw: 0 },
      { note: 'screw spout', op: 'cylinder', col: '#d84a2a', mat: 'matte', base: [0, 0.155, 0], h: 0.025, r: 0.011 },
    ] },
  },
];

const SYSTEM = `You design small 3D models of carried objects for a grim, funny post-apocalyptic text game, and say what each object is.
You read an item's name and description and answer with one JSON object.

Facts:
- class: ${CLASSES.join(', ')}. Pick what the description says it is used for.
- size: tiny (fits in a fist), small (one hand, under 25 cm), medium (25 to 70 cm), large (over 70 cm, two hands).
- condition: ruined, worn, sound or fine, from how the description says it has been treated.
- use_message: only for food and drink: one short plain sentence, second person, said when it is eaten or drunk. Otherwise "".

Parts: the model is built from primitives, in metres. y is up, the object stands on the floor at y = 0, its front faces +z.
Long things (bats, bottles, knives, wrenches) stand upright along y.
- turned: a lathe shape round a vertical axis through "at". "profile" is [y, radius] pairs from the bottom up, y never falling. Use it for handles, bottles and cans. A flat blade is a thin box.
- box: centre "c", half sizes "hs" [x, y, z], "yaw" in degrees about y.
- cylinder: bottom centre "base", height "h", radius "r".
- ellipsoid: centre "c", radii "radii" [x, y, z]. Use it for rounded lumps, fruit, pouches, heads of things.
- rod: a round bar from point "a" to point "b", radius "r". Use it for wire, pipe, straps, prongs.
Every part has "note" (what it is), "op", "col" (#rrggbb) and "mat" (${Object.keys(RECIPE_MATS).join(', ')}).

How to build well:
- Real sizes. A knife is about 0.25 m, a mug 0.1 m, a can 0.12 m, a bat 0.84 m.
- Parts must touch or overlap. Nothing floats.
- 3 to 16 parts. Get the silhouette right first, then add the one or two details the description names (tape, a dent, a label, rust, a stain).
- Colours are worn and muted: dirty steel, faded paint, grime. Use a bright colour only where the description asks for one.
- What the description says about history (rust, tape, blood, repairs) should be visible as colour or a small part.`;

/** Ask the model for a draft. Returns { facts, recipe, raw } or throws with a readable message. */
// A refine is the same conversation one step on: the dev's ask, the draft as it stands now (with any hand edits)
// as the model's own answer, and the change asked for. The model answers with the whole object again, so a part it
// isn't asked about comes back as it was. Earlier refines are already in the draft, so they aren't replayed.
const REFINE = (instruction) => `Change it: ${instruction}
Keep every part you weren't asked to change exactly as it is, with the same numbers. Answer with the whole object.`;

// a recipe back into the shape the model answers in (an ellipsoid's radii as `radii`)
const asAnswer = (recipe, facts) => ({
  class: facts?.class, size: facts?.size, condition: facts?.condition, use_message: facts?.use_message || '',
  parts: (recipe?.parts || []).map((p) => (p.op === 'ellipsoid' ? { ...p, radii: p.r, r: undefined } : p)),
});

export async function forge({ id, name, description, hint, model = DEFAULT_MODEL, temperature = 0.4, current = null, instruction = '' }) {
  const ask = `${name}: ${description}${hint ? `\n(The dev adds: ${hint})` : ''}`;
  const messages = [{ role: 'system', content: SYSTEM }];
  for (const e of EXAMPLES) messages.push({ role: 'user', content: e.ask }, { role: 'assistant', content: JSON.stringify(e.answer) });
  messages.push({ role: 'user', content: ask });
  if (current && instruction) {
    messages.push({ role: 'assistant', content: JSON.stringify(asAnswer(current.recipe, current.facts)) }, { role: 'user', content: REFINE(instruction) });
    temperature = Math.min(temperature, 0.25);
  }
  let res;
  try {
    res = await fetch(`${OLLAMA}/api/chat`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, messages, format: SCHEMA, stream: false, options: { temperature, num_ctx: 8192 } }),
    });
  } catch { throw new Error(`no answer from Ollama at ${OLLAMA}. Install it from ollama.com and run: ollama pull ${model}`); }
  if (!res.ok) throw new Error(`Ollama said ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const raw = (await res.json())?.message?.content || '';
  let out;
  try { out = JSON.parse(raw); } catch { throw new Error('the model answered with something that is not JSON'); }
  const parts = (out.parts || []).map((p) => (p.op === 'ellipsoid' && Array.isArray(p.radii) ? { ...p, r: p.radii, radii: undefined } : p));
  const recipe = cleanRecipe({ id, name, parts });
  const facts = { class: out.class, size: out.size, condition: out.condition, use_message: out.use_message || '' };
  return { facts, recipe, raw };
}

export async function ollamaStatus() {
  try {
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) });
    const models = ((await r.json())?.models || []).map((m) => m.name);
    return { ok: true, url: OLLAMA, models, model: DEFAULT_MODEL, has: models.includes(DEFAULT_MODEL) };
  } catch { return { ok: false, url: OLLAMA, models: [], model: DEFAULT_MODEL, has: false }; }
}

const ID = /^[a-z][a-z0-9_]{1,47}$/;
export const idFromName = (name) => String(name || '').toLowerCase().replace(/^(an?|the)\s+/, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40) || 'item';

/** Write both files and re-bake. Refuses to replace an existing file unless `overwrite`. */
export async function saveForged(root, { recipe, item, overwrite = false }) {
  const id = recipe?.id;
  if (!ID.test(id || '')) throw new Error('the id must be lower_snake');
  if (item?.id !== `item_${id}`) throw new Error(`the item id must be item_${id}`);
  const clean = cleanRecipe(recipe), v = validateRecipe(clean, id);
  if (v.errors.length) throw new Error(v.errors.join('; '));
  const problems = checkItem(item);
  if (problems.length) throw new Error(problems.join('; '));
  const modelPath = join(MODEL_DIR, itemModelFileName(id)), itemPath = join(root, 'content', 'items', `item_${id}.json`);
  if (!overwrite && (existsSync(modelPath) || existsSync(itemPath))) throw new Error(`item_${id} already exists; tick Replace to overwrite it`);
  await writeFile(modelPath, canonicalJson(clean));
  await writeFile(itemPath, canonicalJson(item));
  const bake = bakeItemModels();
  if (bake.errors.length) throw new Error('saved, but the bake failed: ' + bake.errors.join('; '));
  await writeFile(BAKE_OUT, renderModule(bake));
  return { files: [`content/item_models/${itemModelFileName(id)}`, `content/items/item_${id}.json`, 'client/shared/item-recipes.js'], warnings: v.warnings };
}

/** The forge's routes, under /api/forge/. Returns true if it answered. */
export async function forgeRoute(req, res, path, { root, readBody, json }) {
  if (req.method === 'GET' && path === '/api/forge/status') { json(res, 200, await ollamaStatus()); return true; }
  if (req.method === 'POST' && (path === '/api/forge/generate' || path === '/api/forge/save' || path === '/api/forge/item')) {
    let body;
    try { body = JSON.parse((await readBody(req, 256 * 1024)).toString('utf8') || '{}'); } catch { json(res, 400, { error: 'bad JSON' }); return true; }
    try {
      if (path === '/api/forge/generate') {
        const name = String(body.name || '').trim(), description = String(body.description || '').trim();
        if (!name || !description) { json(res, 400, { error: 'a name and a description, please' }); return true; }
        const id = ID.test(body.id || '') ? body.id : idFromName(name);
        // with `current` ({ recipe, facts }) and `instruction`, a refine of that draft rather than a fresh one
        const instruction = String(body.instruction || '').trim().slice(0, 400);
        const current = instruction && body.current?.recipe ? { recipe: cleanRecipe({ ...body.current.recipe, id }), facts: body.current.facts || {} } : null;
        const out = await forge({ id, name, description, hint: String(body.hint || '').slice(0, 300), model: body.model || DEFAULT_MODEL, current, instruction });
        const item = itemFromFacts({ id, name, description }, out.facts);
        const v = validateRecipe(out.recipe, id);
        json(res, 200, { id, ...out, item, errors: v.errors, warnings: [...v.warnings, ...checkItem(item)], bounds: v.errors.length ? null : recipeBounds(out.recipe) });
      } else if (path === '/api/forge/item') {
        // the item file again after the dev changes a fact by hand
        const item = itemFromFacts({ id: body.id, name: body.name, description: body.description }, body.facts || {});
        json(res, 200, { item, warnings: checkItem(item) });
      } else {
        json(res, 200, await saveForged(root, body));
      }
    } catch (e) { json(res, 422, { error: String(e?.message || e) }); }
    return true;
  }
  return false;
}

export { RECIPE_LIMITS };
