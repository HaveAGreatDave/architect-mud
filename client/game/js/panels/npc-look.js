// THE NPC LOOK EDITOR: the Tablet Admin app's Brand New You screen for somebody else (staff only). The same CRT
// menu as the In Between's podium (room-podium.js): tabs, a line a setting with ◀ ▶ to step it, swatches for the
// colours, and the body as it'll be printed beside it, shot by the Archideck's studio camera (card-photo.js
// archiPhoto) off the NPC's own id, so the rolled parts are the ones the room rolls.
//
// It edits a draft of the NPC's flags.figure (docs/flags-keys.md `figure`) and decides nothing: SAVE sends the
// draft as `tabletaction admin n_save {json}`, and plugins/admin/npc-look.js checks every key, keeps what this
// screen can't show, writes the row and repaints the room. A setting left on ROLLED isn't in the figure at all, so
// the id's roll (or the description, with "Clothes from their words" on) dresses that part.

import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';
import { FACE, FACE_TUNE, FACE_SHAPE_HEAD, SKIN_RGB, BODY_TUNE, BODY_SHAPE_CODE, TUNE_MIN, TUNE_MAX, HAIR_STYLES, LEG_MID, TORSO_MID, MOUTH_MID, BODY_FRAMES } from '../../../shared/morphex-catalog.js';
import { HAIR_COLORS, EYE_COLORS, SWATCH } from './morphex-draft.js';
import { FIGURE_CUTS, FIGURE_BOTTOMS, FIGURE_HATS, FIGURE_SCARVES, FIG_FABRIC, HAIR_CUTS } from './figure.js';

const CSS = await loadCss(new URL('./npc-look.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('nlk-css')) return;
  const s = document.createElement('style'); s.id = 'nlk-css'; s.textContent = CSS; document.head.appendChild(s);
  // the podium's faces (docs/reference/fonts.md): VT323 for the words, Sixtyfour for the heading
  for (const [fam, file] of [['PDM VT323', 'vt323.woff2'], ['PDM Sixtyfour', 'sixtyfour.woff2']]) {
    try { const f = new FontFace(fam, `url(${new URL('../../../shared/fonts/' + file, import.meta.url)})`); document.fonts.add(f); f.load().catch(() => {}); } catch { /* monospace */ }
  }
}

// ── the choices ─────────────────────────────────────────────────────────────────────────────────────────────
const rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hexOf = (rgb) => '#' + rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const named = (pairs) => pairs.map(([name, rgb]) => ({ name, v: rgb }));
const HAIR_PAL = named(HAIR_COLORS.map((n) => [n, rgbOf(SWATCH[n])]));
const IRIS_PAL = named(EYE_COLORS.map((n) => [n, rgbOf(SWATCH[n])]));
const SKIN_PAL = named(Object.entries(SKIN_RGB));
const CLOTH_PAL = named([
  ['black', [20, 20, 22]], ['charcoal', [52, 54, 58]], ['grey', [118, 120, 124]], ['white', [228, 226, 220]], ['cream', [222, 210, 180]],
  ['tan', [170, 140, 100]], ['brown', [96, 64, 40]], ['olive', [92, 96, 52]], ['khaki', [150, 140, 96]], ['navy', [28, 36, 66]],
  ['denim', [52, 74, 110]], ['sky', [120, 160, 200]], ['teal', [30, 100, 104]], ['green', [40, 90, 56]], ['maroon', [100, 24, 32]],
  ['red', [170, 30, 34]], ['rust', [150, 70, 36]], ['orange', [214, 110, 30]], ['mustard', [196, 156, 40]], ['pink', [214, 130, 150]],
  ['purple', [80, 44, 110]], ['chrome', [200, 204, 210]],
]);
// the hair's cuts by figure.js index: the street's six, then HAIR_CUTS, named off the MORPHEX catalog where it has one
const CUT_NAMES = { 0: 'crop', 1: 'short', 2: 'messy', 3: 'long', 4: 'quiff', 5: 'skullet' };
for (const [i, c] of Object.entries(HAIR_CUTS)) CUT_NAMES[i] = c.name;
for (const [n, h] of Object.entries(HAIR_STYLES)) if (!(h.cut in CUT_NAMES)) CUT_NAMES[h.cut] = n;
const CUTS = Object.keys(CUT_NAMES).map(Number).sort((a, b) => a - b);
const HEAD_NAMES = Object.fromEntries(Object.entries(FACE_SHAPE_HEAD).map(([n, i]) => [i, n]));
const ROLL = undefined;
const lvl = (pairs) => ({ values: [ROLL, ...pairs.map((p) => p[1])], names: Object.fromEntries(pairs.map(([n, v]) => [String(v), n])) });
const BROW = lvl([['thin', 0.45], ['natural', 0.8], ['heavy', 1.15], ['severe', 1.4]]);
const AGE = lvl([['none', 0], ['some', 0.35], ['lived-in', 0.6], ['old', 0.9]]);
const GRIT = lvl([['clean', 0], ['weathered', 0.45], ['rough', 0.85]]);

// pairs strings ('jaw:2,nose:-3', 's:1,w:-2') read and written one key at a time
const pairsOf = (s) => Object.fromEntries(String(s || '').split(',').filter(Boolean).map((kv) => { const [k, v] = kv.split(':'); return [k, Number(v) || 0]; }));
const pairsStr = (o) => Object.entries(o).filter(([, v]) => v).map(([k, v]) => `${k}:${v}`).join(',');

// A row: `get(d)` and `set(d, v)` on the draft (v undefined puts it back on the roll); a list row has `values`,
// a slider has `range` [lo, hi, step] and `from` (where a first step starts); `pal` names a colour palette.
const key = (k) => ({ get: (d) => d[k], set: (d, v) => { if (v === undefined) delete d[k]; else d[k] = v; } });
const pair = (field, k) => ({
  get: (d) => pairsOf(d[field])[k],
  set: (d, v) => { const o = pairsOf(d[field]); if (v) o[k] = v; else delete o[k]; const s = pairsStr(o); if (s) d[field] = s; else delete d[field]; },
});
const list = (k, label, values, show, hint) => ({ id: k, label, values: [ROLL, ...values], show, hint, ...key(k) });
const colour = (k, label, pal, hint, extra = []) => ({ id: k, label, values: [ROLL, ...extra, ...pal.map((p) => p.v)], pal, hint, ...key(k) });
const slider = (k, label, range, from, show, hint) => ({ id: k, label, range, from, show, hint, ...key(k) });
const level = (k, label, L, hint) => ({ id: k, label, values: L.values, show: (v) => L.names[String(v)] ?? String(v), hint, ...key(k) });
const pct = (v) => `${Math.round(v * 100)}%`;
const tunes = (field, table, codes) => Object.entries(table).filter(([k]) => !codes || codes[k]).map(([k, T]) => ({
  id: field + '.' + k, label: T.label, range: [TUNE_MIN, TUNE_MAX, 1], from: 0, tune: true, show: (v) => (v > 0 ? '+' + v : String(v)), hint: `${T.lo} to ${T.hi}`, ...pair(field, codes ? codes[k] : k),
}));
const names = (o) => Object.keys(o);

const TABS = [['body', 'BODY'], ['face', 'FACE'], ['hair', 'HAIR'], ['clothes', 'CLOTHES']];
function rowsOf(tab) {
  if (tab === 'body') return [
    { id: 'sex', label: 'Sex', values: ['male', 'female'], sex: true, hint: 'Their face, build and hair roll from their sex.' },
    slider('height', 'Height', [1.45, 2.15, 0.01], 1.75, (v) => `${v.toFixed(2)} m`, 'Metres to the crown. Rolled is 1.75.'),
    slider('weight', 'Weight', [0, 1, 0.1], 0.5, pct, 'Lean to heavy.'),
    list('build', 'Build', ['average', 'woman', 'older', 'hunched'], null, 'The body they stand in.'),
    slider('bust', 'Bust', [0, 1, 0.1], 0.5, pct, 'Flat to full.'),
    slider('butt', 'Butt', [0, 1, 0.1], 0.5, pct, 'Flat to big.'),
    slider('muscle', 'Muscle tone', [0, 1, 0.1], 0.5, pct, 'Soft to cut. Rolled leans on their words and their work.'),
    slider('mass', 'Muscle size', [0, 1, 0.1], 0.5, pct, 'Slight to bulky. Half is what their weight gives them.'),
    slider('leg_length', 'Legs', [1.0, 1.2, 0.01], LEG_MID, (v) => v.toFixed(2), 'Their length over the base figure\'s. Rolled is about ' + LEG_MID + '.'),
    slider('torso_length', 'Torso', [0.9, 1.04, 0.01], TORSO_MID, (v) => v.toFixed(2), 'Its length over the base figure\'s. Rolled is about ' + TORSO_MID + '.'),
    { ...list('frame', 'Frame', [...new Set([...BODY_FRAMES.male, ...BODY_FRAMES.female])], null, 'How the weight is carried. A man\'s and a woman\'s sorts differ; one that isn\'t theirs does nothing.') },
    ...tunes('shape', BODY_TUNE, BODY_SHAPE_CODE),
  ];
  if (tab === 'face') return [
    list('head', 'Face shape', Object.keys(HEAD_NAMES).map(Number),(v) => HEAD_NAMES[v] || String(v), 'The sculpted head under everything.'),
    colour('skin', 'Skin tone', SKIN_PAL, 'Any colour: tap the swatch for your own.'),
    colour('iris', 'Eye colour', IRIS_PAL),
    level('brow', 'Brows', BROW),
    list('facial', 'Facial hair', FACE.facial.values, null, 'Drawn on men only.'),
    level('age', 'Age lines', AGE),
    level('grit', 'Skin', GRIT, 'How hard a life shows.'),
    slider('smile', 'Smile', [0, 1, 0.1], 0, pct),
    slider('freckles', 'Freckles', [0, 1, 0.05], 0, pct, 'None to heavy. Rolled gives the fair about one in five.'),
    slider('moles', 'Moles', [0, 3, 1], 0, (v) => String(v)),
    list('makeup', 'Makeup', FACE.makeup.values, null, 'Eyeshadow, blush and the lips. Rolled goes with a face that wears lipstick.'),
    slider('mouth', 'Mouth width', [0.88, 1.1, 0.01], MOUTH_MID, (v) => v.toFixed(2), 'Narrow to wide.'),
    ...tunes('tune', FACE_TUNE),
  ];
  if (tab === 'hair') return [
    colour('hair', 'Hair colour', HAIR_PAL),
    list('hair_style', 'Hair style', CUTS, (v) => CUT_NAMES[v] || String(v)),
    slider('spikes', 'Spikes', [0, 1, 0.1], 0, pct, 'The front row stood up in points.'),
    slider('fan', 'Fan', [0, 1, 0.1], 0, pct, 'Long hair broader, swept up at the sides.'),
  ];
  const none = (v) => (v === false ? 'none' : String(v).replace(/_/g, ' '));
  return [
    { id: 'text', label: 'Clothes from their words', values: [1, ROLL], show: (v) => (v ? 'yes' : 'no'), hint: 'On: what their description says they wear is under everything set here.', ...key('text') },
    list('cut', 'Top', names(FIGURE_CUTS)),
    colour('top', 'Top colour', CLOTH_PAL),
    list('fabric_top', 'Top fabric', names(FIG_FABRIC)),
    colour('shirt', 'Shirt', CLOTH_PAL, 'Under a vest or an open front.'),
    list('bottoms', 'Bottoms', [false, ...names(FIGURE_BOTTOMS)], none, 'Shorts or a skirt over the legs; none is plain trousers.'),
    colour('legs', 'Legs colour', CLOTH_PAL),
    list('fabric_legs', 'Legs fabric', names(FIG_FABRIC)),
    list('boots', 'Shoes', [false, 'steeltoe', 'dress', 'trainer', 'sandal', 'sandal_flat'], (v) => (v === false ? 'boots' : none(v))),
    colour('shoes', 'Shoe colour', CLOTH_PAL),
    list('hat', 'Hat', [false, ...names(FIGURE_HATS)], none),
    colour('hat_col', 'Hat colour', CLOTH_PAL, 'Rolled is the shoes\' colour.'),
    list('scarf', 'Scarf', [false, ...names(FIGURE_SCARVES)], none),
    { ...colour('glasses', 'Glasses', CLOTH_PAL, 'The frames\' colour.', [false]) },
    list('gear', 'Belt and gear', [false], () => 'none'),
    colour('trim', 'Trim', CLOTH_PAL, 'A sportcoat\'s sweater, a coat\'s trim.'),
    colour('tie', 'Tie', CLOTH_PAL),
  ];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const copy = (o) => JSON.parse(JSON.stringify(o || {}));
// where the editor stood, kept across a save (the screen comes back as a new payload)
const kept = new Map();

/**
 * Mount the editor in `host` for `look` ({ id, name, sex, figure, base } from plugins/admin/npc-look.js lookOf).
 * `act(actionId, params)` sends a tablet action. Returns { destroy }.
 */
export function mountNpcLook(host, look, { act }) {
  ensureStyles();
  if (!look?.id) { host.textContent = 'Nobody to edit.'; return { destroy() {} }; }
  const was = { figure: copy(look.figure || { text: 1 }), sex: look.sex };
  const draft = { figure: copy(was.figure), sex: was.sex };
  const S = { tab: 'body', sel: 0, az: 0.35, ...(kept.get(look.id) || {}) };
  const preview = { url: '', busy: false, seq: 0, timer: 0 };
  let dead = false;

  const valueOf = (r) => (r.sex ? draft.sex : r.get(draft.figure));
  const wasOf = (r) => (r.sex ? was.sex : r.get(was.figure));
  const changed = (r) => !same(valueOf(r), wasOf(r));
  const changes = () => TABS.reduce((n, [t]) => n + rowsOf(t).filter(changed).length, 0);

  // the figure the room will draw: the draft over the words' look when it asks for them (figure-text.js npcFigure)
  const effective = () => ({ ...(look.physique && draft.figure.muscle == null ? { physique: look.physique } : {}), ...(draft.figure.text ? { ...(look.wears ? { wears: look.wears } : {}), ...(look.frame ? { frame: look.frame } : {}), ...(look.stoop != null ? { stoop: look.stoop } : {}), ...(look.base || {}), ...draft.figure, text: 1 } : draft.figure) });
  function wantPreview() {
    clearTimeout(preview.timer);
    preview.timer = setTimeout(shoot, 220);
  }
  async function shoot() {
    if (dead) return;
    if (typeof WebGL2RenderingContext === 'undefined') { preview.url = ''; preview.msg = 'NO PREVIEW ON THIS DEVICE'; paint(); return; }
    const seq = ++preview.seq;
    preview.busy = true; paintFig();
    try {
      const { archiPhoto } = await import('./card-photo.js');
      const shot = await archiPhoto({ subject: { kind: 'figure', id: look.id, sex: draft.sex, figure: effective() }, pose: { mood: 'neutral', moodI: 0.5 }, cam: { az: S.az } });
      if (dead || seq !== preview.seq) return;
      preview.url = shot?.plate || ''; preview.msg = shot?.plate ? '' : 'PREVIEW UNAVAILABLE';
    } catch { if (seq === preview.seq) { preview.url = ''; preview.msg = 'PREVIEW UNAVAILABLE'; } }
    preview.busy = false; paintFig();
  }

  function valHtml(r, v) {
    if (r.range) {
      if (v === undefined) return '<b class="nlk-roll">rolled</b>';
      const [lo, hi] = r.range, cells = 11, lit = Math.round(((v - lo) / (hi - lo)) * (cells - 1)) + 1;
      const bar = Array.from({ length: cells }, (_, j) => `<i${j < lit ? ' class="lit"' : ''}${r.tune && j === 5 ? ' data-mid' : ''}></i>`).join('');
      return `<span class="nlk-bar">${bar}</span><b>${esc(r.show ? r.show(v) : String(v))}</b>`;
    }
    if (v === undefined && !r.sex && r.id !== 'text') return '<b class="nlk-roll">rolled</b>';
    if (r.pal) {
      if (v === false) return '<b>none</b>';
      const p = r.pal.find((c) => same(c.v, v)), hex = hexOf(v);
      return `<label class="nlk-sw" style="--sw:${hex}" title="Pick any colour"><input type="color" value="${hex}" data-pick="${esc(r.id)}"></label><b>${esc(p ? p.name : hex)}</b>`;
    }
    return `<b>${esc(r.show ? r.show(v) : String(v).replace(/_/g, ' '))}</b>`;
  }
  function rowHtml(r, i) {
    const v = valueOf(r), ch = changed(r), rolledAway = !r.sex && v !== undefined && r.id !== 'text';
    return `<div class="nlk-row${i === S.sel ? ' on' : ''}${ch ? ' ch' : ''}" data-i="${i}">
      <span class="nlk-l">${esc(r.label)}${rolledAway ? `<button type="button" class="nlk-x" data-x="${i}" title="Back to the roll" aria-label="Back to the roll">↺</button>` : ''}</span>
      <button type="button" class="nlk-step" data-d="-1" aria-label="Previous">◀</button><span class="nlk-v">${valHtml(r, v)}</span><button type="button" class="nlk-step" data-d="1" aria-label="Next">▶</button></div>`;
  }
  function paintFig() {
    const fig = host.querySelector('.nlk-fig');
    if (!fig) return;
    const img = fig.querySelector('img');
    if (preview.url && (!img || img.getAttribute('src') !== preview.url)) fig.querySelector('.nlk-pic').innerHTML = `<img alt="${esc(look.name)} as they'll look" src="${preview.url}">`;
    const w = fig.querySelector('.nlk-wait');
    w.textContent = preview.busy ? 'SCANNING' : preview.msg || '';
    w.hidden = !preview.busy && !preview.msg;
  }
  function paint() {
    if (dead) return;
    const rows = rowsOf(S.tab);
    S.sel = Math.max(0, Math.min(rows.length - 1, S.sel));
    const n = changes(), listTop = host.querySelector('.nlk-list')?.scrollTop || 0;
    host.innerHTML = `<div class="nlk-page"><div class="nlk-tube">
      <div class="nlk-head"><span class="nlk-title">ARCHITECT - BRAND NEW YOU</span><button type="button" class="nlk-back" data-act="back">◀ NPCS</button></div>
      <div class="nlk-who">${esc(look.name)} <small>${esc(look.id)}</small></div>
      <div class="nlk-body">
        <div class="nlk-you"><div class="nlk-fig"><div class="nlk-pic"></div><span class="nlk-wait"></span></div>
          <div class="nlk-turn"><button type="button" data-turn="-1" aria-label="Turn left">⟲</button><span>AS PRINTED</span><button type="button" data-turn="1" aria-label="Turn right">⟳</button></div></div>
        <div class="nlk-menu">
          <div class="nlk-tabs" role="tablist">${TABS.map(([k, t]) => { const c = rowsOf(k).filter(changed).length; return `<button type="button" role="tab" class="nlk-tab${S.tab === k ? ' on' : ''}" aria-selected="${S.tab === k}" data-tab="${k}">${t}${c ? `<sup>${c}</sup>` : ''}</button>`; }).join('')}</div>
          <div class="nlk-list">${rows.map(rowHtml).join('')}</div>
          <div class="nlk-hint">${esc(rows[S.sel]?.hint || '')}</div>
        </div>
      </div>
      <div class="nlk-foot"><span class="nlk-n">${n ? `${n} change${n > 1 ? 's' : ''} to print` : 'no changes yet'}</span>
        <button type="button" class="nlk-ghost" data-act="clear"${look.figure ? '' : ' disabled'} title="Take their settled look off: the roll and their words dress them">ROLL AGAIN</button>
        <button type="button" class="nlk-ghost" data-act="revert"${n ? '' : ' disabled'}>REVERT</button>
        <button type="button" class="nlk-go" data-act="save"${n ? '' : ' disabled'}>PRINT ⏎</button></div>
    </div><i class="nlk-roll-band" aria-hidden="true"></i></div>`;
    const list = host.querySelector('.nlk-list');
    list.scrollTop = listTop;
    const on = list.querySelector('.nlk-row.on');
    if (on) { const top = on.offsetTop - list.offsetTop, bot = top + on.offsetHeight; if (top < list.scrollTop) list.scrollTop = top; else if (bot > list.scrollTop + list.clientHeight) list.scrollTop = bot - list.clientHeight; }
    paintFig();
  }
  const set = (r, v) => { if (r.sex) draft.sex = v; else r.set(draft.figure, v); };
  function step(i, d) {
    const r = rowsOf(S.tab)[i];
    if (!r) return;
    S.sel = i;
    const v = valueOf(r);
    if (r.range) {
      const [lo, hi, st] = r.range, from = v === undefined ? r.from : v + d * st;
      set(r, Math.round(Math.max(lo, Math.min(hi, from)) * 100) / 100);
    } else {
      const L = r.values, cur = L.findIndex((x) => same(x, v)), nx = cur < 0 ? (d > 0 ? 0 : L.length - 1) : (cur + d + L.length) % L.length;
      set(r, L[nx]);
    }
    paint(); wantPreview();
  }
  function save() {
    if (!changes()) return;
    kept.set(look.id, { tab: S.tab, sel: S.sel, az: S.az });
    act('n_save', JSON.stringify({ id: look.id, sex: draft.sex, figure: draft.figure }));
  }

  host.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.tab) { S.tab = b.dataset.tab; S.sel = 0; paint(); return; }
    if (b?.dataset.turn) { S.az += Number(b.dataset.turn) * 0.6; wantPreview(); return; }
    if (b?.dataset.x) { const r = rowsOf(S.tab)[+b.dataset.x]; if (r) { set(r, undefined); S.sel = +b.dataset.x; paint(); wantPreview(); } return; }
    if (b?.dataset.act === 'back') { act('n_list'); return; }
    if (b?.dataset.act === 'revert') { draft.figure = copy(was.figure); draft.sex = was.sex; paint(); wantPreview(); return; }
    if (b?.dataset.act === 'save') { save(); return; }
    if (b?.dataset.act === 'clear') {
      if (window.confirm(`Take ${look.name}'s settled look off? The roll and their description dress them again, and anything this screen can't show (props, eye stalks) goes too.`)) act('n_clear', look.id);
      return;
    }
    if (e.target.closest('.nlk-sw')) return;   // the colour picker opens itself
    const row = e.target.closest('.nlk-row');
    if (row) { const i = +row.dataset.i; if (b?.dataset.d) step(i, +b.dataset.d); else if (i !== S.sel) { S.sel = i; paint(); } }
  });
  // a colour of your own: the picker's value, as the row's colour
  host.addEventListener('input', (e) => {
    const id = e.target?.dataset?.pick;
    if (!id) return;
    const r = rowsOf(S.tab).find((x) => x.id === id);
    if (!r) return;
    r.set(draft.figure, rgbOf(e.target.value));
    wantPreview();
  });
  host.addEventListener('change', (e) => { if (e.target?.dataset?.pick) paint(); });
  // the wheel nudges a slider only on the selected line, so scrolling past the list changes nothing
  host.addEventListener('wheel', (e) => {
    const row = e.target.closest('.nlk-row');
    if (row && +row.dataset.i === S.sel && rowsOf(S.tab)[S.sel]?.range) { e.preventDefault(); step(S.sel, e.deltaY < 0 ? 1 : -1); }
  }, { passive: false });

  paint();
  wantPreview();
  return { destroy() { dead = true; clearTimeout(preview.timer); kept.set(look.id, { tab: S.tab, sel: S.sel, az: S.az }); } };
}
