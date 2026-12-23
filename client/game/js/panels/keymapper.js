// Settings → Controls: the keymapper. Every key in the registry (client/shared/keybinds.js) by group, with a search.
// Click an action and press its new key; Escape cancels. A key another action already uses says which, and offers a
// swap or to clear the other. Each row resets to its default, and so does the whole list. Desktop only: a phone has
// no keyboard to map, so tablet-os.js leaves the page out there. docs/reference/keybinds.md
import { loadCss, escapeHtml as esc } from '../../../shared/dom.js';
import {
  KEY_GROUPS, keyActions, keyAction, keyParts, keyLabel, bindingOf, conflictsFor, refuseReason,
  setBinding, setBindings, resetBinding, resetAllBindings, beginCapture, onKeybindsChange,
} from '../../../shared/keybinds.js';

const SHEET = await loadCss(new URL('./keymapper.css', import.meta.url));
function ensureCss() {
  if (!SHEET || document.getElementById('km-css')) return;
  const s = document.createElement('style');
  s.id = 'km-css';
  s.textContent = SHEET;
  document.head.appendChild(s);
}

// Kept across a repaint of the tablet, which rebuilds the page
const ui = { q: '', sure: false, listen: null, mods: [], clash: null, note: null, root: null, stop: null, unsub: null };

const caps = (b, cls = '') => {
  const parts = keyParts(b);
  return parts.length ? parts.map((p) => `<kbd class="km-cap${cls}">${esc(p)}</kbd>`).join('<span class="km-plus">+</span>') : '<span class="km-none">No key</span>';
};

function rowHtml(a) {
  const listening = ui.listen === a.id;
  const clash = ui.clash?.id === a.id ? ui.clash : null;
  const note = ui.note?.id === a.id ? ui.note.text : '';
  const alts = (a.alt || []).map((k) => keyLabel(k)).filter(Boolean);
  const keys = listening
    ? `<span class="km-listen">${ui.mods.length ? ui.mods.map((m) => `<kbd class="km-cap">${esc(m)}</kbd>`).join('<span class="km-plus">+</span>') + '<span class="km-plus">+</span>…' : 'Press a key'}</span>`
    : caps(a.key);
  const sub = [a.hint, alts.length ? 'also ' + alts.join(', ') : '', a.fixed ? a.fixed : ''].filter(Boolean).join(' · ');
  const label = `${a.label}: ${keyLabel(a.key) || 'no key'}${a.fixed ? ', fixed' : ''}`;
  const bind = a.fixed
    ? `<div class="km-bind km-fixed" aria-label="${esc(label)}"><span class="km-label">${esc(a.label)}<span class="km-sub">${esc(sub)}</span></span><span class="km-keys"><span class="km-lock" aria-hidden="true">🔒</span>${keys}</span></div>`
    : `<button type="button" class="km-bind" data-km-bind="${esc(a.id)}" aria-label="${esc(label)}. Change" aria-pressed="${listening}"><span class="km-label">${esc(a.label)}${sub ? `<span class="km-sub">${esc(sub)}</span>` : ''}</span><span class="km-keys">${keys}</span></button>`;
  const tools = listening
    ? `<span class="km-tools"><button type="button" class="km-btn" data-km-clear="${esc(a.id)}">Clear</button><button type="button" class="km-btn" data-km-cancel="1">Cancel</button></span>`
    : (a.changed ? `<button type="button" class="km-reset" data-km-reset="${esc(a.id)}" title="Back to ${esc(keyLabel(a.def) || 'no key')}" aria-label="Reset ${esc(a.label)} to ${esc(keyLabel(a.def) || 'no key')}">↺</button>` : '<span class="km-reset-gap"></span>');
  let extra = '';
  if (listening) extra = `<div class="km-msg">${note ? `<b>${esc(note)}</b> ` : ''}Press the new key for ${esc(a.label)}. Hold Ctrl, Alt or Shift with it for a combination. <kbd class="km-cap">Esc</kbd> cancels.</div>`;
  else if (clash) {
    const names = clash.others.map((o) => `<b>${esc(o.label)}</b> <span class="km-grp">(${esc(o.group)})</span>`).join(', ');
    const swap = clash.others.length === 1 && clash.canSwap;
    extra = `<div class="km-clash" role="alert"><span>${caps(clash.b)} is already ${names}.</span><span class="km-tools">`
      + (swap ? `<button type="button" class="km-btn km-primary" data-km-swap="1">Swap keys</button>` : '')
      + `<button type="button" class="km-btn${swap ? '' : ' km-primary'}" data-km-take="1">Use it here, clear ${clash.others.length === 1 ? 'the other' : 'the others'}</button>`
      + `<button type="button" class="km-btn" data-km-cancel="1">Cancel</button></span></div>`;
  }
  return `<div class="km-row${a.changed ? ' km-changed' : ''}${a.fixed ? ' km-isfixed' : ''}${listening ? ' km-listening' : ''}${clash ? ' km-hasclash' : ''}" data-km-row="${esc(a.id)}">${bind}${tools}${extra}</div>`;
}

function matches(a, q) {
  if (!q) return true;
  const hay = [a.label, a.group, a.hint, keyLabel(a.key), ...(a.alt || []).map(keyLabel)].join(' ').toLowerCase();
  return q.split(/\s+/).every((w) => hay.includes(w));
}

function listHtml() {
  const q = ui.q.trim().toLowerCase();
  const all = keyActions();
  const groups = [...KEY_GROUPS, ...new Set(all.map((a) => a.group).filter((g) => !KEY_GROUPS.includes(g)))];
  let shown = 0;
  const html = groups.map((g) => {
    const rows = all.filter((a) => a.group === g && (matches(a, q) || a.id === ui.listen || a.id === ui.clash?.id));
    if (!rows.length) return '';
    shown += rows.length;
    const changed = rows.filter((a) => a.changed).length;
    return `<section class="km-group" aria-label="${esc(g)}"><h4 class="km-gh">${esc(g)}${changed ? `<span class="km-count">${changed} changed</span>` : ''}</h4>${rows.map(rowHtml).join('')}</section>`;
  }).join('');
  return shown ? html : `<div class="km-empty">Nothing matches “${esc(ui.q)}”.</div>`;
}

function paint() {
  const root = ui.root;
  if (!root?.isConnected) return;
  const list = root.querySelector('.km-list');
  const focusId = list.contains(document.activeElement) ? document.activeElement.closest('[data-km-row]')?.dataset.kmRow : null;
  list.innerHTML = listHtml();
  // Reset all asks once ("Reset 4 keys?"), so a stray click can't wipe a whole layout
  const n = keyActions().filter((a) => a.changed).length;
  if (!n) ui.sure = false;
  const all = root.querySelector('.km-reset-all');
  all.disabled = !n;
  all.textContent = ui.sure ? `Reset ${n} key${n === 1 ? '' : 's'}?` : 'Reset all';
  all.classList.toggle('km-sure', ui.sure);
  // focus stays on the row it was on, so a keyboard player isn't thrown to the top
  if (focusId) {
    const row = list.querySelector(`[data-km-row="${CSS.escape(focusId)}"]`);
    (row?.querySelector('.km-primary') || row?.querySelector('.km-bind'))?.focus({ preventScroll: true });
  }
}

const say = (text) => { const l = ui.root?.querySelector('.km-live'); if (l) l.textContent = text; };

function stopListening() {
  ui.stop?.();
  ui.stop = null;
  ui.listen = null;
  ui.mods = [];
}

function listen(id) {
  stopListening();
  ui.clash = null;
  ui.note = null;
  ui.listen = id;
  const a = keyAction(id);
  ui.stop = beginCapture({
    alive: () => !!ui.root?.isConnected,
    onModifiers(mods) { ui.mods = mods; paint(); },
    onCancel() { ui.stop = null; ui.listen = null; ui.mods = []; ui.note = null; paint(); say('Cancelled.'); },
    onKey(b) { took(id, b); },
  });
  paint();
  say(`Press the new key for ${a.label}. Escape cancels.`);
}

// A key was pressed while listening for action `id`
function took(id, b) {
  const a = keyAction(id);
  ui.mods = [];
  if (b === bindingOf(id)) { stopListening(); ui.note = null; paint(); say(`${a.label} stays on ${keyLabel(b)}.`); return; }
  const why = refuseReason(id, b);
  if (why) { ui.note = { id, text: `${keyLabel(b)}: ${why}.` }; paint(); say(`${keyLabel(b)} can't be used. ${why}.`); return; }
  const others = conflictsFor(id, b);
  const fixed = others.find((o) => o.fixed);
  if (fixed) { ui.note = { id, text: `${keyLabel(b)} is ${fixed.label} (${fixed.group}), which can't be moved.` }; paint(); say(ui.note.text); return; }
  stopListening();
  ui.note = null;
  if (!others.length) {
    setBinding(id, b);
    say(`${a.label} is now ${keyLabel(b)}.`);
    return;
  }
  // a swap gives the other action this one's old key, so that key has to suit it and clash with nothing else
  const old = bindingOf(id), o = others[0];
  const canSwap = others.length === 1 && !!old && !refuseReason(o.id, old)
    && conflictsFor(o.id, old).every((x) => x.id === id);
  ui.clash = { id, b, others, canSwap };
  paint();
  say(`${keyLabel(b)} is already ${others.map((x) => x.label).join(', ')}. Swap, clear the other, or cancel.`);
  ui.root?.querySelector(`[data-km-row="${CSS.escape(id)}"] .km-primary`)?.focus({ preventScroll: true });
}

function onClick(e) {
  const t = e.target.closest('button');
  if (!t || !ui.root.contains(t)) return;
  const d = t.dataset;
  if (ui.sure && !t.classList.contains('km-reset-all')) { ui.sure = false; paint(); }
  if (d.kmBind) { if (ui.listen === d.kmBind) { stopListening(); paint(); } else listen(d.kmBind); return; }
  if (d.kmCancel) { stopListening(); ui.clash = null; ui.note = null; paint(); say('Cancelled.'); return; }
  if (d.kmClear) { const id = d.kmClear; stopListening(); setBinding(id, ''); say(`${keyAction(id).label} has no key now.`); return; }
  if (d.kmReset) { resetBinding(d.kmReset); say(`${keyAction(d.kmReset).label} is back to ${keyLabel(bindingOf(d.kmReset)) || 'no key'}.`); return; }
  if (d.kmSwap && ui.clash) {
    const { id, b, others } = ui.clash, old = bindingOf(id);
    ui.clash = null;
    setBindings([[id, b], [others[0].id, old]]);
    say(`Swapped: ${keyAction(id).label} is ${keyLabel(b)}, ${others[0].label} is ${keyLabel(old)}.`);
    return;
  }
  if (d.kmTake && ui.clash) {
    const { id, b, others } = ui.clash;
    ui.clash = null;
    setBindings([[id, b], ...others.map((o) => [o.id, ''])]);
    say(`${keyAction(id).label} is ${keyLabel(b)}; ${others.map((o) => o.label).join(', ')} ${others.length === 1 ? 'has' : 'have'} no key now.`);
    return;
  }
  if (t.classList.contains('km-reset-all')) {
    if (!ui.sure) { ui.sure = true; paint(); say('Press again to put every key back to its default.'); return; }
    ui.sure = false;
    stopListening();
    ui.clash = null;
    resetAllBindings();
    say('Every key is back to its default.');
  }
}

export function mountKeymapper(host) {
  ensureCss();
  stopListening();
  ui.clash = null;
  ui.note = null;
  ui.root = host;
  host.innerHTML = `<div class="km">
    <div class="km-top">
      <input type="search" class="km-search" placeholder="Search actions or keys" aria-label="Search actions or keys" value="${esc(ui.q)}" spellcheck="false" autocomplete="off">
      <button type="button" class="km-btn km-reset-all">Reset all</button>
    </div>
    <p class="km-help">Click an action, then press its new key. <kbd class="km-cap">Esc</kbd> cancels. Your keys are kept in this browser.</p>
    <div class="km-live" aria-live="polite"></div>
    <div class="km-list"></div>
  </div>`;
  host.addEventListener('click', onClick);
  const search = host.querySelector('.km-search');
  search.addEventListener('input', () => { ui.q = search.value; ui.sure = false; paint(); });
  // Escape in the search clears it before it reaches the tablet; Escape on a clash cancels it
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (e.target === search && search.value) { search.value = ''; ui.q = ''; paint(); e.preventDefault(); e.stopPropagation(); return; }
    if (ui.clash) { ui.clash = null; paint(); say('Cancelled.'); e.preventDefault(); e.stopPropagation(); }
  });
  ui.unsub?.();
  ui.unsub = onKeybindsChange(() => { if (ui.root?.isConnected) paint(); else { ui.unsub?.(); ui.unsub = null; } });
  paint();
}
