import { sendCmdSilent } from '../net.js';
import { state } from '../state.js';
import { HAIR_STYLE_NAMES, MIS_TUNE, BODY_TUNE, TUNE_MIN, TUNE_MAX } from '../../../shared/morphex-catalog.js';
import { playerFigure, lookOfPlayer } from '../../../shared/player-figure.js';

const HAIR_COLORS  = ['black','dark brown','brown','auburn','dirty blonde','blonde','red','grey','white','silver','dyed blue','dyed green','dyed purple','dyed red'];
const HAIR_LENGTHS = ['shaved','short','medium','long','very_long'];
// the MORPHEX catalog's styles, the same list the server checks
const HAIR_STYLES  = HAIR_STYLE_NAMES;
const EYE_COLORS   = ['brown','dark brown','blue','light blue','green','hazel','grey','amber'];
const BREAST_SIZES  = ['flat','small','medium','large','very large'];
const TESTICLE_SIZES= ['small','average','large','very large'];
const MALE_ASS_SIZES  = ['flat','small','average','round','large'];
const FEMALE_ASS_SIZES= ['flat','small','average','round','large','enormous'];
// Mirrors SEXUALITIES in server/engine/mis.js — keep the two in step.
const SEXUALITIES   = ['Male', 'Female', 'Male and Female', 'None'];

function heightDesc(cm) {
  if (cm < 158) return 'short';
  if (cm < 168) return 'slightly below average';
  if (cm < 178) return 'average height';
  if (cm < 188) return 'tall';
  return 'very tall';
}

function buildDesc(kg, cm) {
  const bmi = kg / Math.pow(cm / 100, 2);
  if (bmi < 18.5) return 'lean';
  if (bmi < 22)   return 'slender';
  if (bmi < 25)   return 'average build';
  if (bmi < 28)   return 'stocky';
  return 'heavyset';
}

function cmToImperial(cm) {
  const totalIn = cm / 2.54;
  const feet = Math.floor(totalIn / 12);
  const inches = Math.round(totalIn % 12);
  return { feet, inches };
}

function imperialToCm(feet, inches) {
  return Math.round((parseInt(feet) * 12 + parseInt(inches)) * 2.54);
}

function kgToLbs(kg) { return Math.round(kg / 0.453592); }
function lbsToKg(lbs) { return Math.round(lbs * 0.453592); }

let _modal = null;
let _currentData = null;

export function openMorphexPanel(data) {
  _currentData = data;

  if (!_modal) {
    _modal = document.createElement('div');
    _modal.id = 'morphex-modal';
    _modal.classList.add('modal-overlay'); _modal.style.cssText = 'background:rgba(0,0,0,0.78);z-index:500;display:flex;padding:16px;box-sizing:border-box';
    // Close on backdrop click only when the press STARTED on the backdrop too.
    // Dragging a selection out of an input releases over the overlay, and the
    // resulting click retargets to the common ancestor (_modal) — which used to
    // close the terminal mid-edit.
    let _downOnBackdrop = false;
    _modal.addEventListener('mousedown', e => { _downOnBackdrop = e.target === _modal; });
    _modal.addEventListener('click', e => {
      if (e.target === _modal && _downOnBackdrop) _dismiss();
      _downOnBackdrop = false;
    });
    document.body.appendChild(_modal);
  }
  _modal.style.display = 'flex';
  _render(data);
}

export function closeMorphexPanel() { _close(); }

function _close() {
  if (_modal) _modal.style.display = 'none';
}

// The player putting the panel down (the ✕ or the backdrop), as opposed to the
// server's own morphex_close. A chargen panel reports it: in the prologue,
// bringing the terminal up and closing it is a whole visit, change or no change,
// and the attendant answers when the panel is out of the way.
function _dismiss() {
  if (!_modal || _modal.style.display === 'none') return;
  _close();
  if (_currentData?.chargen) sendCmdSilent('morphex closed');
}

function _sel(id, options, selected) {
  const opts = options.map(o =>
    `<option value="${o}"${o === selected ? ' selected' : ''}>${o}</option>`
  ).join('');
  return `<select id="${id}" style="background:var(--bg3);border:1px solid var(--border);color:var(--text);font-family:var(--font-mono);font-size:11px;padding:4px 6px;width:100%;box-sizing:border-box">${opts}</select>`;
}

function _numInput(id, value, min, max, step) {
  return `<input id="${id}" type="number" min="${min}" max="${max}" step="${step||1}" value="${value}" style="background:var(--bg3);border:1px solid var(--border);color:var(--text);font-family:var(--font-mono);font-size:11px;padding:4px 6px;width:100%;box-sizing:border-box">`;
}

function _statRow(label, value, dim = false) {
  return `<div style="display:flex;padding:5px 0;border-bottom:1px solid var(--bg3);gap:8px">
    <span style="color:var(--text-dim);font-size:11px;min-width:80px;flex-shrink:0">${label}</span>
    <span style="color:${dim ? 'var(--text-dim)' : 'var(--text)'};font-size:11px">${value}</span>
  </div>`;
}

function _modRow(label, control) {
  return `<div style="display:grid;grid-template-columns:85px 1fr;align-items:center;gap:8px;padding:5px 0;border-bottom:1px solid var(--bg3)">
    <span style="color:var(--text-dim);font-size:11px">${label}</span>
    ${control}
  </div>`;
}

function _sectionHeader(text) {
  return `<div style="padding:8px 0 4px;font-size:10px;text-transform:uppercase;letter-spacing:1.5px;color:var(--text-dim)">${text}</div>`;
}

function _render(d) {
  const sex       = d.biological_sex || 'male';
  // kept on the client's player too, so your own voice (npc-bubbles.js selfSaid) follows a change made here
  if (state.player && d.biological_sex) state.player.biological_sex = d.biological_sex;
  const isMis     = d.mis_active;
  const app       = d.appearance_data || {};
  const sexuality = d.sexuality || 'Male';
  const h      = d.height_cm || 170;
  const w      = d.weight_kg || 70;
  const hs     = d.hair_style  || 'short';
  const hl     = d.hair_length || 'short';
  const hc     = d.hair_color  || 'brown';
  const ec     = d.eye_color   || 'brown';
  const isFree = !d.appearance_free_used;
  // Chargen terminals (the prologue's) drop the current-appearance sheet and the
  // balance/cost box — the player is being made, has no credits, first change free.
  const chargen = !!d.chargen;

  const imp = cmToImperial(h);
  const lbs = kgToLbs(w);

  // ── Character sheet ──────────────────────────────────────────
  let sheet = [
    _statRow('Sex',    sex.charAt(0).toUpperCase() + sex.slice(1)),
    _statRow('Height', `${imp.feet}'${imp.inches}": ${heightDesc(h)}`),
    _statRow('Build',  buildDesc(w, h)),
    _statRow('Weight', `${lbs} lbs`),
    _statRow('Hair',   `${hs}, ${hl}, ${hc}`),
    _statRow('Eyes',   ec),
  ].join('');

  if (isMis) {
    sheet += _sectionHeader('Biological');
    sheet += _statRow('Sexuality', sexuality);
    if (sex === 'male') {
      sheet += _statRow('Penis',     `${app.penis_length_cm || 13}cm (${(((app.penis_length_cm || 13) / 2.54)).toFixed(2)}\")`);
      sheet += _statRow('Testicles', app.testicle_size || 'average');
      sheet += _statRow('Ass',       app.ass_size || 'average');
      sheet += _statRow('State',     d.erect ? 'erect' : 'flaccid', true);
    } else {
      sheet += _statRow('Breasts', app.breast_size || 'medium');
      sheet += _statRow('Ass',     app.ass_size || 'average');
      sheet += _statRow('Labia',   app.labia_style || 'average');
    }
  }

  const balanceColor = (d.credits || 0) >= 10 ? 'var(--green)' : 'var(--red)';
  const freeTag = isFree
    ? `<span style="color:var(--accent)">First change: FREE</span>`
    : `<span style="color:var(--text-dim)">10₵ per change</span>`;

  // ── Modification controls ─────────────────────────────────────
  const sexControl = `<div style="display:flex;gap:10px;align-items:center">
    <label style="display:flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;color:var(--text)">
      <input type="radio" name="mx-sex" value="male" ${sex === 'male' ? 'checked' : ''}> Male
    </label>
    <label style="display:flex;align-items:center;gap:4px;font-size:11px;cursor:pointer;color:var(--text)">
      <input type="radio" name="mx-sex" value="female" ${sex === 'female' ? 'checked' : ''}> Female
    </label>
  </div>`;

  const heightControl = `<div style="display:flex;gap:6px;align-items:center">
    ${_numInput('mx-feet', imp.feet, 4, 7)} <span style="color:var(--text-dim);font-size:11px">ft</span>
    ${_numInput('mx-inches', imp.inches, 0, 11)} <span style="color:var(--text-dim);font-size:11px">in</span>
  </div>`;

  let mods = [
    _sectionHeader('Appearance'),
    _modRow('Sex',         sexControl),
    _modRow('Hair Color',  _sel('mx-hc', HAIR_COLORS, hc)),
    _modRow('Hair Length', _sel('mx-hl', HAIR_LENGTHS, hl)),
    _modRow('Hair Style',  _sel('mx-hs', HAIR_STYLES, hs)),
    _modRow('Eye Color',   _sel('mx-ec', EYE_COLORS, ec)),
    _modRow('Height',      heightControl),
    _modRow('Weight (lbs)',_numInput('mx-lbs', lbs, 88, 330)),
  ].join('');

  // the body's sliders (BODY_TUNE), for everybody, 10₵ each moved
  mods += _sectionHeader('Body: 10₵ per slider');
  for (const [k, T] of Object.entries(BODY_TUNE)) {
    const v = Number(app.shape?.[k]) || 0;
    mods += _modRow(T.label, `<input type="range" id="mx-shape-${k}" min="${TUNE_MIN}" max="${TUNE_MAX}" step="1" value="${v}" title="${T.lo} to ${T.hi}" aria-label="${T.label}, ${T.lo} to ${T.hi}" oninput="this.nextElementSibling.textContent = this.value > 0 ? '+' + this.value : this.value"><output style="font-size:11px;color:var(--text-dim);min-width:2em;display:inline-block;text-align:right">${v > 0 ? '+' + v : v}</output>`);
  }

  if (isMis) {
    mods += _sectionHeader('Biological');
    mods += _modRow('Sexuality', _sel('mx-sexuality', SEXUALITIES, sexuality));
    if (sex === 'male') {
      mods += _sectionHeader('Biological: 5₵/cm');
      mods += _modRow('Length (cm)', _numInput('mx-penis', app.penis_length_cm || 13, 0.6, 38.1, 0.1));
      mods += _modRow('Testicles',   _sel('mx-testicle', TESTICLE_SIZES, app.testicle_size || 'average'));
      mods += _modRow('Ass Size',    _sel('mx-ass', MALE_ASS_SIZES, app.ass_size || 'average'));
    } else {
      mods += _sectionHeader('Biological: 5₵/tier');
      mods += _modRow('Breast Size', _sel('mx-breast', BREAST_SIZES, app.breast_size || 'medium'));
      mods += _modRow('Ass Size',    _sel('mx-ass', FEMALE_ASS_SIZES, app.ass_size || 'average'));
    }
    // the body sliders (MIS_TUNE), 10₵ each moved
    mods += _sectionHeader('Body: 10₵ per slider');
    for (const [k, T] of Object.entries(MIS_TUNE)) {
      if (T.sex && T.sex !== sex) continue;
      const v = Number(app[T.key]) || 0;
      mods += _modRow(T.label, `<input type="range" id="mx-body-${k}" min="${TUNE_MIN}" max="${TUNE_MAX}" step="1" value="${v}" title="${T.lo} to ${T.hi}" aria-label="${T.label}, ${T.lo} to ${T.hi}" oninput="this.nextElementSibling.textContent = this.value > 0 ? '+' + this.value : this.value"><output style="font-size:11px;color:var(--text-dim);min-width:2em;display:inline-block;text-align:right">${v > 0 ? '+' + v : v}</output>`);
    }
  }

  const applyBtnStyle = 'background:var(--accent);border:none;color:var(--bg);font-family:var(--font-mono);font-size:12px;font-weight:bold;padding:8px 24px;cursor:pointer;border-radius:2px;letter-spacing:1px';

  // ── Full modal HTML ───────────────────────────────────────────
  _modal.innerHTML = `
  <div style="background:var(--bg2);border:1px solid var(--border);border-radius:4px;width:900px;max-width:100%;max-height:90vh;overflow-y:auto;font-family:var(--font-mono)">

    <div style="padding:12px 16px;border-bottom:1px solid var(--border);display:flex;justify-content:space-between;align-items:flex-start">
      <div>
        <div style="font-size:13px;font-weight:bold;color:var(--accent);text-transform:uppercase;letter-spacing:2px">☆ MORPHEX 9000 BioSculpt Terminal</div>
        <div style="font-size:10px;color:var(--text-dim);margin-top:3px">Complimentary cosmetic reconfiguration. Results may vary. Not liable for existential crises.</div>
      </div>
      <button id="mx-close" style="background:none;border:none;color:var(--text-dim);font-size:18px;cursor:pointer;padding:0 4px;line-height:1;flex-shrink:0">✕</button>
    </div>

    <div style="display:grid;grid-template-columns:${chargen ? '200px 1fr' : '200px 1fr 1fr'};min-height:200px">

      <div style="padding:14px 10px;border-right:1px solid var(--border);display:flex;flex-direction:column;align-items:center;gap:6px">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.5px;color:var(--text-dim);align-self:flex-start">Preview</div>
        <div id="mx-preview" style="width:180px;aspect-ratio:5/7;background:var(--bg3);border-radius:2px;display:flex;align-items:center;justify-content:center;overflow:hidden">
          <span style="font-size:10px;color:var(--text-dim)">Rendering…</span>
        </div>
      </div>

      ${chargen ? '' : `<div style="padding:14px 16px;border-right:1px solid var(--border)">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.5px;color:var(--text-dim);margin-bottom:8px">Current Appearance</div>
        ${sheet}
        <div style="margin-top:12px;padding:8px 10px;background:var(--bg3);border-radius:2px;font-size:11px;display:flex;justify-content:space-between;align-items:center">
          <span style="color:var(--text-dim)">Balance: <span style="color:${balanceColor}">${d.credits || 0}₵</span></span>
          ${freeTag}
        </div>
      </div>`}

      <div style="padding:14px 16px">
        <div style="font-size:10px;text-transform:uppercase;letter-spacing:1.5px;color:var(--text-dim);margin-bottom:8px">Modifications</div>
        ${mods}
      </div>

    </div>

    <div style="padding:12px 16px;border-top:1px solid var(--border);display:flex;align-items:center;justify-content:space-between;gap:12px">
      <div id="mx-toast" style="font-size:11px;color:var(--accent);flex:1">${d.toast || ''}</div>
      <button id="mx-apply" style="${applyBtnStyle}">Apply Changes</button>
    </div>

  </div>`;

  // ── Events ────────────────────────────────────────────────────
  document.getElementById('mx-close').addEventListener('click', _dismiss);

  // the preview follows the form: any change re-shoots the draft
  _modal.querySelectorAll('select, input').forEach(el => {
    el.addEventListener('change', _queuePreview);
    if (el.type === 'number') el.addEventListener('input', _queuePreview);
  });
  _queuePreview();

  document.getElementById('mx-apply').addEventListener('click', () => {
    const d = _currentData;
    if (!d) return;
    const cmds = [];

    const newSex = _modal.querySelector('input[name="mx-sex"]:checked')?.value;
    if (newSex && newSex !== d.biological_sex) cmds.push(`morphex sex ${newSex}`);

    const newHc = document.getElementById('mx-hc')?.value;
    if (newHc && newHc !== d.hair_color) cmds.push(`morphex hair color ${newHc}`);

    const newHl = document.getElementById('mx-hl')?.value;
    if (newHl && newHl !== d.hair_length) cmds.push(`morphex hair length ${newHl}`);

    const newHs = document.getElementById('mx-hs')?.value;
    if (newHs && newHs !== d.hair_style) cmds.push(`morphex hair style ${newHs}`);

    const newEc = document.getElementById('mx-ec')?.value;
    if (newEc && newEc !== d.eye_color) cmds.push(`morphex eye color ${newEc}`);

    const feet = document.getElementById('mx-feet')?.value;
    const inches = document.getElementById('mx-inches')?.value;
    if (feet !== undefined && inches !== undefined) {
      const newCm = imperialToCm(feet, inches);
      if (newCm !== (d.height_cm || 170)) cmds.push(`morphex height ${newCm}`);
    }

    const lbsVal = document.getElementById('mx-lbs')?.value;
    if (lbsVal !== undefined) {
      const newKg = lbsToKg(parseInt(lbsVal));
      if (newKg !== (d.weight_kg || 70)) cmds.push(`morphex weight ${newKg}`);
    }

    const app = d.appearance_data || {};
    if (d.mis_active) {
      const newSexuality = document.getElementById('mx-sexuality')?.value;
      if (newSexuality && newSexuality !== (d.sexuality || 'Male')) cmds.push(`morphex sexuality ${newSexuality}`);

      if (d.biological_sex === 'male') {
        const newPenis = Math.round(parseFloat(document.getElementById('mx-penis')?.value) * 10) / 10;
        if (!isNaN(newPenis) && newPenis !== (app.penis_length_cm || 13)) cmds.push(`morphex penis ${newPenis}`);
        const newTesticle = document.getElementById('mx-testicle')?.value;
        if (newTesticle && newTesticle !== (app.testicle_size || 'average')) cmds.push(`morphex testicle ${newTesticle}`);
      } else {
        const newBreast = document.getElementById('mx-breast')?.value;
        if (newBreast && newBreast !== (app.breast_size || 'medium')) cmds.push(`morphex breast ${newBreast}`);
      }
      const newAss = document.getElementById('mx-ass')?.value;
      if (newAss && newAss !== (app.ass_size || 'average')) cmds.push(`morphex ass ${newAss}`);
      for (const [k, T] of Object.entries(MIS_TUNE)) {
        const el = document.getElementById(`mx-body-${k}`);
        if (el && Number(el.value) !== (Number(app[T.key]) || 0)) cmds.push(`morphex body ${k} ${Number(el.value)}`);
      }
    }

    for (const k of Object.keys(BODY_TUNE)) {
      const el = document.getElementById(`mx-shape-${k}`);
      if (el && Number(el.value) !== (Number(app.shape?.[k]) || 0)) cmds.push(`morphex shape ${k} ${Number(el.value)}`);
    }

    if (!cmds.length) {
      document.getElementById('mx-toast').textContent = 'No changes detected.';
      return;
    }

    document.getElementById('mx-toast').textContent = 'Applying…';
    for (const cmd of cmds) sendCmdSilent(cmd);
  });
}

// ── Preview ────────────────────────────────────────────────────
// The body the form describes, shot by the Archideck's studio camera (card-photo.js archiPhoto) from the same
// playerFigure() the Room Stage draws a player with, so what's shown is what you'll look like. It decides
// nothing; buying is still the morphex verbs. No WebGL2 leaves the box saying so.
let _previewTimer = 0, _previewSeq = 0, _photoMod = null;

function _draft() {
  const d = _currentData || {};
  const look = lookOfPlayer(d);
  const v = (id) => document.getElementById(id)?.value;
  const sex = _modal.querySelector('input[name="mx-sex"]:checked')?.value || d.biological_sex || 'male';
  if (v('mx-hc')) look.hair_color = v('mx-hc');
  if (v('mx-hl')) look.hair_length = v('mx-hl');
  if (v('mx-hs')) look.hair_style = v('mx-hs');
  if (v('mx-ec')) look.eye_color = v('mx-ec');
  const feet = v('mx-feet'), inches = v('mx-inches'), lbs = parseInt(v('mx-lbs'));
  if (feet !== undefined && inches !== undefined) { const cm = imperialToCm(feet, inches); if (cm > 0) look.height_cm = cm; }
  if (lbs > 0) look.weight_kg = lbsToKg(lbs);
  look.sex = sex;
  look.shape = {};
  for (const k of Object.keys(BODY_TUNE)) { const n = Number(v(`mx-shape-${k}`)); if (n) look.shape[k] = n; }
  // the mature layer's body: the form's sizes, so the preview carries them (player-figure.js misBody)
  if (d.mis_active) {
    const app = d.appearance_data || {}, body = { sex };
    for (const k of ['nipple_size', 'areola_size', 'labia_size', 'testicle_size']) if (app[k] != null) body[k] = app[k];
    body.penis_length_cm = parseFloat(v('mx-penis')) || app.penis_length_cm || 13;
    if (v('mx-testicle')) body.testicle_size = v('mx-testicle');
    for (const [k, T] of Object.entries(MIS_TUNE)) if (v(`mx-body-${k}`) !== undefined) body[T.key] = Number(v(`mx-body-${k}`));
    look.body = body;
  }
  return { sex, look };
}

function _queuePreview() {
  clearTimeout(_previewTimer);
  _previewTimer = setTimeout(_shootPreview, 250);
}

async function _shootPreview() {
  const box = document.getElementById('mx-preview');
  if (!box) return;
  const seq = ++_previewSeq;
  const { sex, look } = _draft();
  const msg = (t) => { box.innerHTML = `<span style="font-size:10px;color:var(--text-dim);padding:8px;text-align:center">${t}</span>`; };
  if (typeof WebGL2RenderingContext === 'undefined') { msg('No preview on this device.'); return; }
  box.style.opacity = '0.6';
  try {
    _photoMod ??= import('./card-photo.js');
    const { archiPhoto } = await _photoMod;
    const shot = await archiPhoto({ subject: { kind: 'figure', id: 'morphex-preview', sex, figure: playerFigure(look) },
      // the pose the podium prints you in (room-podium.js): arms out, no idle, so no phone and nothing folded away
      pose: { clip: 'tpose', phase: 0.25, mood: 'neutral', moodI: 0.5 }, cam: { az: 0.35 } });
    if (seq !== _previewSeq || !document.getElementById('mx-preview')) return;
    box.style.opacity = '1';
    if (!shot?.plate) { msg('Preview unavailable.'); return; }
    box.innerHTML = `<img src="${shot.plate}" alt="Preview of your chosen appearance" style="width:100%;height:100%;object-fit:cover;display:block">`;
  } catch (e) {
    if (seq === _previewSeq) { box.style.opacity = '1'; msg('Preview unavailable.'); }
  }
}
