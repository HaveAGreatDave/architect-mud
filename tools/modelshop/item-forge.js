// The Item Forge page (item-forge.html). The server asks the model and works out the numbers (item-forge.mjs);
// this page shows the draft through the card studio and lets the dev change any of it before saving.
import { validateRecipe, cleanRecipe } from '/client/shared/item-recipe.js';

const $ = (id) => document.getElementById(id);
const CLASSES = ['blunt_weapon', 'edged_weapon', 'food', 'drink', 'tool', 'trinket'];
const SIZES = ['tiny', 'small', 'medium', 'large'];
const CONDITIONS = ['ruined', 'worn', 'sound', 'fine'];
// the studio's four looks. It can't shoot from behind (past about 2.3 the lens is in the sweep), so the
// back of a thing is seen from the other three-quarter and from high up.
const ANGLES = [{ name: 'three-quarter', az: 0.5, el: -0.32 }, { name: 'other side', az: -0.9, el: -0.3 }, { name: 'front', az: 0, el: -0.1 }, { name: 'from above', az: 1.2, el: -0.9 }];

let id = null, studio = null, drawSeq = 0;
const fill = (sel, list) => { sel.innerHTML = list.map((v) => `<option>${v}</option>`).join(''); };
fill($('f-class'), CLASSES); fill($('f-size'), SIZES); fill($('f-condition'), CONDITIONS);

function note(lines, bad = false) {
  $('notes').innerHTML = '';
  for (const l of [].concat(lines).filter(Boolean)) {
    const d = document.createElement('div'); d.textContent = l; if (bad) d.className = 'bad'; $('notes').append(d);
  }
}
const post = async (url, body) => {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j;
};

$('description').addEventListener('input', () => {
  const n = $('description').value.trim().length;
  $('count').textContent = `${n} / 300`; $('count').classList.toggle('over', n > 300);
});

async function status() {
  const s = await (await fetch('/api/forge/status')).json();
  const sel = $('model');
  sel.innerHTML = (s.models.length ? s.models : [s.model]).map((m) => `<option ${m === s.model ? 'selected' : ''}>${m}</option>`).join('');
  $('status').textContent = !s.ok ? `Ollama isn't running at ${s.url}. Install it from ollama.com, then: ollama pull ${s.model}`
    : s.has ? `Ollama ready, ${s.models.length} model${s.models.length === 1 ? '' : 's'}` : `Ollama is up but has no ${s.model}: ollama pull ${s.model}, or pick another`;
}

// ── the preview: the card studio, four looks ────────────────────────────────────────────────────
async function draw(recipe) {
  const seq = ++drawSeq, stage = $('stage');
  const v = validateRecipe(recipe, recipe?.id || 'recipe');
  $('parts').textContent = `${recipe?.parts?.length || 0} parts`;
  if (v.errors.length) { note(v.errors, true); return; }
  stage.innerHTML = '';
  const cells = ANGLES.map((a) => {
    const d = document.createElement('div'); d.className = 'shot'; d.innerHTML = `<div style="padding:60px 0">${a.name}…</div>`;
    stage.append(d); return d;
  });
  studio ??= import('/client/game/js/panels/card-photo.js');
  const { archiPhoto } = await studio;
  for (let i = 0; i < ANGLES.length; i++) {
    if (seq !== drawSeq) return;
    const a = ANGLES[i];
    const shot = await archiPhoto({ subject: { kind: 'item', model: recipe }, pose: { frame: 'full' }, cam: { az: a.az, el: a.el, fov: 26 }, studio: { rank: 'common' } });
    if (seq !== drawSeq) return;
    cells[i].innerHTML = shot?.plate ? `<img src="${shot.plate}" alt="${a.name}"><div>${a.name}</div>` : `<div style="padding:60px 0">${a.name}: no picture</div>`;
  }
}

const facts = () => ({ class: $('f-class').value, size: $('f-size').value, condition: $('f-condition').value, use_message: $('f-use').value });
function readRecipe() {
  try { return JSON.parse($('recipe').value); } catch (e) { note('the recipe is not JSON: ' + e.message, true); return null; }
}
async function refreshItem() {
  if (!id) return;
  try {
    const { item, warnings } = await post('/api/forge/item', { id, name: $('name').value, description: $('description').value, facts: facts() });
    $('item').value = JSON.stringify(item, null, 2);
    note(warnings, true);
  } catch (e) { note(e.message, true); }
}
for (const el of ['f-class', 'f-size', 'f-condition']) $(el).addEventListener('change', refreshItem);
$('f-use').addEventListener('change', refreshItem);

// ── steps: the first draft, each refine and each hand edit, so Undo can go back one ─────────────
const steps = [];
function showHistory() {
  $('history').innerHTML = '';
  steps.forEach((s, i) => {
    const li = document.createElement('li'); li.textContent = s.label;
    if (i === steps.length - 1) li.className = 'now';
    $('history').append(li);
  });
  $('history').scrollTop = 1e6;
  $('undo').disabled = steps.length < 2;
}
function apply(s) {
  $('f-class').value = s.facts.class; $('f-size').value = s.facts.size; $('f-condition').value = s.facts.condition; $('f-use').value = s.facts.use_message || '';
  $('recipe').value = JSON.stringify(s.recipe, null, 2);
  $('item').value = JSON.stringify(s.item, null, 2);
  draw(s.recipe);
}
function push(label, s) { steps.push({ label, ...s }); showHistory(); apply(s); }
const current = () => { const r = readRecipe(); return r ? { recipe: r, facts: facts() } : null; };

async function ask(btn, body, label) {
  const was = btn.textContent;
  btn.disabled = true; btn.textContent = 'Thinking…'; note('');
  try {
    const out = await post('/api/forge/generate', { name: $('name').value, description: $('description').value, hint: $('hint').value, model: $('model').value, ...body });
    id = out.id;
    if (!body.instruction) steps.length = 0;
    push(label, { recipe: out.recipe, facts: out.facts, item: out.item });
    note([...out.errors, ...out.warnings], out.errors.length > 0);
    return true;
  } catch (e) { note(e.message, true); return false; }
  finally { btn.disabled = false; btn.textContent = was; }
}

$('generate').addEventListener('click', () => ask($('generate'), {}, 'first draft'));

$('refine').addEventListener('click', async () => {
  const instruction = $('instruction').value.trim();
  if (!instruction) return $('instruction').focus();
  if (!id) return note('Generate a first draft, then refine it.', true);
  const cur = current();
  if (!cur) return;
  if (await ask($('refine'), { id, current: cur, instruction }, instruction)) $('instruction').value = '';
});
$('instruction').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('refine').click(); } });

$('undo').addEventListener('click', () => {
  if (steps.length < 2) return;
  steps.pop(); showHistory(); apply(steps[steps.length - 1]);
});
document.addEventListener('keydown', (e) => {
  if (e.ctrlKey && e.key === 'z' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName)) { e.preventDefault(); $('undo').click(); }
});

$('redraw').addEventListener('click', () => {
  const r = readRecipe();
  if (!r) return;
  const clean = cleanRecipe(r);
  let item; try { item = JSON.parse($('item').value); } catch { item = steps.at(-1)?.item || null; }
  if (id) push('hand edit', { recipe: clean, facts: facts(), item });
  else { $('recipe').value = JSON.stringify(clean, null, 2); draw(clean); }
});
showHistory();

$('save').addEventListener('click', async () => {
  const recipe = readRecipe();
  let item;
  try { item = JSON.parse($('item').value); } catch (e) { return note('the item file is not JSON: ' + e.message, true); }
  if (!recipe) return;
  try {
    const out = await post('/api/forge/save', { recipe, item, overwrite: $('overwrite').checked });
    note(['Saved:', ...out.files, ...out.warnings, 'Run `npm run content:import` to put it in your local database.']);
  } catch (e) { note(e.message, true); }
});

window.msNav?.shortcuts?.([{ group: 'Forge', keys: ['Ctrl', 'Enter'], does: 'generate' }]);
document.addEventListener('keydown', (e) => { if (e.ctrlKey && e.key === 'Enter') $('generate').click(); });
status();
