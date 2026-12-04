// Smart action bar. A contextual row of verb buttons that re-reads the current
// room from #area-content on every look/move (driven by parseZoneInfo) and
// surfaces only the verbs that apply here. Always on, every device (data-smart-ui
// is pinned to "on" in applySettings) — it's the primary command surface now.
//
// A verb button can now open a MULTI-STEP flow, not just a single target
// chooser: e.g. Switch → On/Off → which light. Flows are modelled as a tree of
// choice nodes and rendered in a stackable bottom-sheet with Back navigation.
// Single-option steps auto-advance, so a room with one enemy still fires Attack
// on the first tap while a room with three lights walks you down Switch→On→pick.
//
// Every actionable room entity ships as a .action-link span carrying
// data-action + data-target (see describe.js). Furniture links additionally
// carry data-actions — the piece's full affordance set (furnitureVerbs: from
// flags.interactions + the specialized-action registry) — so the bar offers
// sit/lie/lean/watch/switch only where they actually apply; doors carry
// data-lock so lock/unlock show only on lockable doors, and lights carry an
// adjacent .light-state (on/off) sibling for the switch label plus a data-piece
// bare name (their data-target is the switch itself). This module is a
// thumb-friendly re-presentation of those links; each leaf fires a real command
// (attack/talk/take/loot/examine, turn on|off, open/close/lock/unlock, knock,
// look through, sit/lie/lean/watch, scavenge) via sendCmd.
import { sendCmd, sendCmdSilent } from '../net.js';
import { appendMsg } from '../render.js';
import { buildMacroNodes, openMacroManager, isMacroRunning, abortMacros } from './smartbar-macros.js';

// ── Do you have a tablet yet? ────────────────────────────────────────────────
// Everyone who has ever finished the prologue does, so this starts TRUE and the
// server only ever turns it off — the prologue plugin pushes `tablet_access:false`
// while you're in its corridor and `true` when the clone vat issues the device
// (dispatch.js → setTabletAccess). With it off, the three anchors below don't
// render: a control that opens something you don't own is a lie about the fiction,
// and the refusal you'd get from typing `tablet` is the only place that belongs.
let _tabletAccess = true;
// The arrival itself: a chip pinned to the left of the bar that asks to be tapped,
// and takes the walkthrough with it. It gives up after TABLET_OFFER_MS rather than
// sitting there forever — a player who ignored it has answered the question.
let _tabletOffer = false;
let _offerTimer = null;
const TABLET_OFFER_MS = 25000;

export function setTabletAccess(has) {
  const next = !!has;
  if (next === _tabletAccess) return;
  _tabletAccess = next;
  if (!next) clearTabletOffer();
  renderSmartBar();
}

// The chip. Rendered from renderSmartBar (so a look or a move can't wipe it) and
// removed either by the tap or by the timer.
export function showTabletOffer() {
  if (_tabletOffer) return;
  _tabletOffer = true;
  clearTimeout(_offerTimer);
  // Ignored is a real answer: the chip goes, and the server is told the walkthrough
  // isn't happening so the prologue can get on with its last beat (the poster).
  _offerTimer = setTimeout(() => {
    clearTabletOffer();
    sendCmdSilent('tabletdone');
  }, TABLET_OFFER_MS);
  renderSmartBar();
}

function clearTabletOffer() {
  clearTimeout(_offerTimer);
  _offerTimer = null;
  if (!_tabletOffer) return;
  _tabletOffer = false;
  renderSmartBar();
}

// Tapped. Open the device and run its walkthrough from the top — the seen-marker is
// cleared first because this IS the first time, and a stale marker from an earlier
// character on this browser would otherwise silently swallow the tutorial the chip
// just promised. The tour's own end reports back (`tabletdone`, see tour.js
// endTour); the 20s check covers the tablet failing to open at all.
function takeTabletOffer() {
  clearTabletOffer();
  import('./tour.js').then((t) => {
    t.resetTabletTour?.();
    sendCmd('tablet');
    setTimeout(() => { if (!t.tourRunning?.()) sendCmdSilent('tabletdone'); }, 20000);
  });
}

// ── Flow node model ─────────────────────────────────────────────────────────
// A node is one of:
//   leaf:   { label, cmd, logLabel? }        — tapping it fires `cmd`
//   branch: { label, title, options:[node] } — tapping it opens the next step
// A top-level smart action is just the root branch (or leaf) shown on the bar.

// Title-case a raw target name for display (raw targets are lowercased for cmds).
function titleCase(s) {
  return String(s).replace(/\b\w/g, (c) => c.toUpperCase());
}

// Build a branch that lets you pick one of `items`, mapping each to a node via
// `toNode`. Returns null when there's nothing to pick — the button won't show.
function pick(label, title, items, toNode) {
  if (!items || !items.length) return null;
  return { label, title, options: items.map(toNode) };
}

// ── Room scan ────────────────────────────────────────────────────────────────
// Read the live room into a structured model. Everything derives from the
// .action-link spans describe.js already emits — no new protocol.
function scanRoom(area) {
  const m = {
    enemies: [], npcs: [], players: [], items: [], corpses: [],
    furniture: [], windows: [], doors: [],
  };
  if (!area) return m;

  for (const el of area.querySelectorAll('span.action-link[data-action]')) {
    const action = el.dataset.action;
    const target = el.dataset.target;
    if (!action || !target) continue;
    const label = el.dataset.label || el.textContent.trim();
    const cls = el.classList;

    if (cls.contains('enemy-link')) m.enemies.push({ target, label, id: el.dataset.instanceId || '' });
    else if (cls.contains('npc-link')) m.npcs.push({ target, label });
    else if (cls.contains('player-link')) m.players.push({ target, label });
    else if (cls.contains('room-item')) m.items.push({ target, label });
    else if (cls.contains('corpse-link')) m.corpses.push({ target, label });
    else if (cls.contains('door-link')) {
      // data-target is "door <dir>"; strip to bare direction for other verbs.
      // data-lock is present ("owned"/"locked") only on doors that have a lock.
      const dir = target.replace(/^door\s+/i, '');
      m.doors.push({ target, dir, label, lock: el.dataset.lock || '' });
    } else if (cls.contains('furniture-link')) {
      if (action === 'look') {
        // Windows: data-target is "through <window>".
        m.windows.push({ target, label });
      } else {
        // data-actions carries this piece's full affordance set (server-derived
        // from flags.interactions + the specialized-action registry).
        const verbs = (el.dataset.actions || '').split(/\s+/).filter(Boolean);
        // Every verb here is built by pasting the piece's name onto the verb, so
        // it wants the BARE name — not the click target, which for a light is
        // "off desk lamp" (the pane clicks straight through to the switch).
        // data-piece carries the name whenever the two differ.
        const entry = { target: el.dataset.piece || target, label, verbs };
        // Lights carry an adjacent (on)/(off) state span, used for the switch label.
        const sib = el.nextElementSibling;
        if (sib && sib.classList.contains('light-state')) entry.on = sib.classList.contains('light-on');
        m.furniture.push(entry);
      }
    }
  }
  return m;
}

// ── The catalog ───────────────────────────────────────────────────────────────
// Ordered list of smart actions. Each build(m) returns a flow node or null.
// Kept generous on purpose so we can eyeball how crowded the bar gets.
const CATALOG = [
  // Personal device — always available regardless of room, so it's the fixed
  // left-hand anchor of the (otherwise context-sensitive) bar and rendered a
  // touch brighter than the room verbs. One tap opens Tablet OS, the home for
  // Skills/Stats/Map/Music/Bank/etc. now that those quick-cmd buttons are gone.
  { build: () => (_tabletAccess ? { label: 'Tablet', cmd: 'tablet', accent: true } : null) },

  // Fast lane to the INV app's Inventory page — same accent as Tablet, sits right
  // beside it. Opens the tablet with no CRT boot delay (client-side onFire).
  // Labelled for the app it opens: the tablet app is INV, so the shortcut says INV.
  { build: () => (_tabletAccess ? { label: 'INV', accent: true, onFire: () => import('./tablet-os.js').then(m => m.openTabletToInventory?.()) } : null) },

  // Fast lane to the Quests app root — same accent anchor, sits right after Inv.
  // Opens the tablet with no CRT boot delay (client-side onFire).
  { build: () => (_tabletAccess ? { label: 'Quests', accent: true, onFire: () => import('./tablet-os.js').then(m => m.openTabletToQuests?.()) } : null) },

  // Combat / social — single target, fires immediately when there's just one.
  { build: (m) => pick('Attack', 'Attack what?', m.enemies,
      (e) => ({ label: e.label, cmd: `attack ${e.id || e.target.toLowerCase()}`, logLabel: `attack ${e.label}` })) },
  { build: (m) => pick('Talk', 'Talk to whom?', m.npcs,
      (n) => ({ label: n.label, cmd: `talk ${n.target.toLowerCase()}`, logLabel: `talk ${n.label}` })) },

  // Items on the ground — pick one, or grab everything.
  { build: (m) => {
      if (!m.items.length) return null;
      const opts = m.items.map((it) => ({ label: it.label, cmd: `take ${it.target.toLowerCase()}`, logLabel: `take ${it.label}` }));
      if (m.items.length > 1) opts.push({ label: 'Everything', cmd: 'take all' });
      return { label: 'Take', title: 'Take what?', options: opts };
    } },
  { build: (m) => pick('Loot', 'Loot which corpse?', m.corpses,
      (c) => ({ label: c.label, cmd: `loot ${c.target}`, logLabel: `loot ${c.label}` })) },

  // ⭐ The exemplar: Switch → On/Off → which light. Gated on the piece actually
  // affording `switch` (so streetlights and non-lights never offer it).
  { build: (m) => {
      const lights = m.furniture.filter((f) => f.verbs.includes('switch'));
      if (!lights.length) return null;
      const dirStep = (dir) => pick(titleCase(dir), `Turn ${dir} which light?`, lights,
        (l) => ({ label: `${titleCase(l.label)}${l.on === undefined ? '' : l.on ? ' (on)' : ' (off)'}`, cmd: `turn ${dir} ${l.target.toLowerCase()}`, logLabel: `turn ${dir} ${l.label}` }));
      return { label: 'Switch', title: 'Turn the light…', options: [dirStep('on'), dirStep('off')] };
    } },

  // Doors. Open/Close/Knock apply to any door; Lock/Unlock only to doors that
  // actually have a lock (data-lock present).
  { build: (m) => pick('Open', 'Open which door?', m.doors,
      (d) => ({ label: d.label, cmd: `open ${d.target}`, logLabel: `open ${d.label}` })) },
  { build: (m) => pick('Close', 'Close which door?', m.doors,
      (d) => ({ label: d.label, cmd: `close ${d.target}`, logLabel: `close ${d.label}` })) },
  { build: (m) => pick('Lock', 'Lock which door?', m.doors.filter((d) => d.lock),
      (d) => ({ label: d.label, cmd: `lock ${d.target}`, logLabel: `lock ${d.label}` })) },
  { build: (m) => pick('Unlock', 'Unlock which door?', m.doors.filter((d) => d.lock),
      (d) => ({ label: d.label, cmd: `unlock ${d.target}`, logLabel: `unlock ${d.label}` })) },
  { build: (m) => pick('Knock', 'Knock on which door?', m.doors,
      (d) => ({ label: d.label, cmd: `knock ${d.dir}`, logLabel: `knock ${d.label}` })) },

  // Windows.
  { build: (m) => pick('Look', 'Look through which window?', m.windows,
      (w) => ({ label: w.label, cmd: `look ${w.target}`, logLabel: `look ${w.label}` })) },

  // Furniture postures — only pieces that declare the affordance in data-actions.
  { build: (m) => pick('Sit', 'Sit on what?', m.furniture.filter((f) => f.verbs.includes('sit')),
      (f) => ({ label: f.label, cmd: `sit ${f.target.toLowerCase()}`, logLabel: `sit ${f.label}` })) },
  { build: (m) => pick('Lie', 'Lie on what?', m.furniture.filter((f) => f.verbs.includes('lie')),
      (f) => ({ label: f.label, cmd: `lie ${f.target.toLowerCase()}`, logLabel: `lie ${f.label}` })) },
  { build: (m) => pick('Lean', 'Lean on what?', m.furniture.filter((f) => f.verbs.includes('lean')),
      (f) => ({ label: f.label, cmd: `lean ${f.target.toLowerCase()}`, logLabel: `lean ${f.label}` })) },
  { build: (m) => pick('Watch', 'Watch what?', m.furniture.filter((f) => f.verbs.includes('watch')),
      (f) => ({ label: f.label, cmd: `watch ${f.target.toLowerCase()}`, logLabel: `watch ${f.label}` })) },

  // Examine anything named in the room.
  { build: (m) => {
      const all = [...m.furniture, ...m.npcs, ...m.players, ...m.enemies, ...m.items, ...m.corpses];
      return pick('Examine', 'Examine what?', all,
        (x) => ({ label: x.label, cmd: `examine ${x.target}`, logLabel: `examine ${x.label}` }));
    } },

  // Targetless verb — a plain one-tap button, no sheet.
  { build: () => ({ label: 'Search', cmd: 'scavenge' }) },
];

// Affordance verbs the curated CATALOG above already renders (postures + the
// switch synonyms + the always-on examine/look/door verbs). Anything a piece
// declares in data-actions that isn't here gets an auto-generated button.
const HANDLED = new Set(['sit', 'lie', 'lean', 'watch', 'switch', 'flip', 'turn', 'examine', 'look', 'open', 'close']);

// Build a button for every unrecognized affordance verb, grouped by verb across
// the furniture that declares it (e.g. Read/Drink/Use on the pieces that carry
// them). Curated verbs never come through here. These verbs aren't posture
// verbs, so they target the bare name — matching the server's verbTarget().
function autoVerbNodes(m) {
  const byVerb = new Map();
  for (const f of m.furniture) {
    for (const v of f.verbs) {
      if (HANDLED.has(v)) continue;
      if (!byVerb.has(v)) byVerb.set(v, []);
      byVerb.get(v).push(f);
    }
  }
  const nodes = [];
  for (const [verb, items] of byVerb) {
    nodes.push(pick(titleCase(verb), `${titleCase(verb)} what?`, items,
      (f) => ({ label: f.label, cmd: `${verb} ${f.target.toLowerCase()}`, logLabel: `${verb} ${f.label}` })));
  }
  return nodes;
}

// ── Sheet navigator ───────────────────────────────────────────────────────────
let _sheet = null;
// Remove the sheet AND its Escape handler. The listener has to live on `document` to
// catch a keypress when focus is anywhere, so it can't be cleaned up by removing the
// element — it's stashed on the overlay (see renderStep) and torn down here. renderStep
// calls closeSheet first thing, so a step-to-step re-render can never stack two.
function closeSheet() {
  if (_sheet?._onKey) document.removeEventListener('keydown', _sheet._onKey, true);
  _sheet?.remove();
  _sheet = null;
}

const PAGE_SIZE = 4; // options shown per sheet page before it paginates

// Collapse single-option steps so obvious paths fire on the first tap.
function descend(node) {
  while (node.options && node.options.length === 1) node = node.options[0];
  return node;
}

// Render one step of a flow. `stack` is the breadcrumb of branches we descended
// through (powers Back); `page` is the current page within a long option list.
function renderStep(node, stack, page = 0) {
  closeSheet();
  const options = node.options.filter(Boolean);
  const pages = Math.max(1, Math.ceil(options.length / PAGE_SIZE));
  page = Math.min(Math.max(0, page), pages - 1);

  const overlay = document.createElement('div');
  overlay.className = 'smart-sheet-overlay';
  overlay.innerHTML = `
    <div class="smart-sheet">
      <div class="smart-sheet-title">${node.title || node.label || ''}</div>
      <div class="smart-sheet-list"></div>
      <div class="smart-sheet-pager"></div>
      <div class="smart-sheet-nav"></div>
    </div>`;

  const list = overlay.querySelector('.smart-sheet-list');
  for (const raw of options.slice(page * PAGE_SIZE, page * PAGE_SIZE + PAGE_SIZE)) {
    const child = descend(raw);
    const btn = document.createElement('button');
    btn.className = 'smart-sheet-item';
    btn.textContent = child.label;
    btn.addEventListener('click', () => {
      if (child.options) renderStep(child, [...stack, node]);
      else { sendCmd(child.cmd, child.logLabel); closeSheet(); }
    });
    list.appendChild(btn);
  }

  // Pager row — only when the list spills past one page.
  const pager = overlay.querySelector('.smart-sheet-pager');
  if (pages > 1) {
    const prev = document.createElement('button');
    prev.className = 'smart-sheet-page';
    prev.textContent = '‹ Prev';
    prev.disabled = page === 0;
    prev.addEventListener('click', () => renderStep(node, stack, page - 1));
    const ind = document.createElement('span');
    ind.className = 'smart-sheet-page-ind';
    ind.textContent = `${page + 1}/${pages}`;
    const next = document.createElement('button');
    next.className = 'smart-sheet-page';
    next.textContent = 'Next ›';
    next.disabled = page === pages - 1;
    next.addEventListener('click', () => renderStep(node, stack, page + 1));
    pager.append(prev, ind, next);
  } else {
    pager.remove();
  }

  const nav = overlay.querySelector('.smart-sheet-nav');
  if (stack.length) {
    const back = document.createElement('button');
    back.className = 'smart-sheet-cancel';
    back.textContent = '‹ Back';
    back.addEventListener('click', () => renderStep(stack[stack.length - 1], stack.slice(0, -1)));
    nav.appendChild(back);
  }
  const cancel = document.createElement('button');
  cancel.className = 'smart-sheet-cancel';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', closeSheet);
  nav.appendChild(cancel);

  overlay.addEventListener('click', (e) => { if (e.target === overlay) closeSheet(); });

  // Escape closes it — and on a nested step, steps BACK one level first, mirroring the
  // two buttons in the nav. A modal you can only dismiss by finding and clicking its
  // Cancel is a modal that feels stuck: the keyboard is already where your hands are
  // (you got here from a bar button while typing), and Esc is what every other overlay
  // in the client answers to. Capture-phase and stopped, so the same keypress can't
  // also reach the game's input handler and cancel something else behind the sheet.
  const onKey = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    if (stack.length) renderStep(stack[stack.length - 1], stack.slice(0, -1));
    else closeSheet();
  };
  // Held on the overlay so closeSheet's removal takes the listener with it — no
  // document-level handler to leak or double-bind when a step re-renders.
  overlay._onKey = onKey;
  document.addEventListener('keydown', onKey, true);

  document.body.appendChild(overlay);
  _sheet = overlay;
}

// Entry point for a bar button: collapse trivial chains, then fire or open.
function runNode(node) {
  const n = descend(node);
  if (n.onFire) n.onFire();            // client-side handler (e.g. open a panel)
  else if (n.options) renderStep(n, []);
  else sendCmd(n.cmd, n.logLabel);
}

// ── Custom order (drag-to-reorder) ──────────────────────────────────────────────
// A localStorage list of button identity keys. Overrides the default layout above.
const ORDER_KEY = 'architect_smartbar_order';
function loadBarOrder() {
  try { return JSON.parse(localStorage.getItem(ORDER_KEY)) || []; } catch { return []; }
}
function saveBarOrder(keys) {
  try { localStorage.setItem(ORDER_KEY, JSON.stringify(keys)); } catch {}
}

// Stable identity for a node so its saved position survives room-driven rebuilds.
function nodeKey(node) {
  if (node.macroStop) return 'stop';
  if (node.macroAdd) return 'add';
  if (node.macro) return 'macro:' + node.macroId;
  if (node.accent) return 'anchor:' + String(node.label).toLowerCase();
  return 'verb:' + String(node.label || '').toLowerCase();
}

// The button just left of pointer x (drag insertion target), skipping the lifted one.
function dragAfterElement(bar, x) {
  const els = [...bar.querySelectorAll('.smart-btn:not(.smart-btn-dragging)')];
  let best = { offset: -Infinity, el: null };
  for (const el of els) {
    const box = el.getBoundingClientRect();
    const offset = x - (box.left + box.width / 2);
    if (offset < 0 && offset > best.offset) best = { offset, el };
  }
  return best.el;
}

// Long-press to lift a button, then drag to reorder; drop saves the new order.
// Delegated on the (persistent) bar element and wired once, so it survives the
// per-room re-renders that recreate the buttons.
let _dragWired = false;
function wireDragReorder(bar) {
  if (_dragWired) return;
  _dragWired = true;
  const LONG_MS = 350, MOVE_CANCEL = 10;
  let pressTimer = null, dragging = false, dragEl = null, sx = 0, sy = 0, suppressClick = false;

  const cancelPress = () => { if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; } };

  bar.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('.smart-btn');
    if (!btn) return;
    sx = e.clientX; sy = e.clientY;
    cancelPress();
    pressTimer = setTimeout(() => {
      pressTimer = null;
      dragging = true;
      dragEl = btn;
      btn.classList.add('smart-btn-dragging');
      bar.style.touchAction = 'none';        // stop the row scrolling under the drag
      try { bar.setPointerCapture(e.pointerId); } catch {}
    }, LONG_MS);
  });

  bar.addEventListener('pointermove', (e) => {
    if (!dragging) {
      if (pressTimer && (Math.abs(e.clientX - sx) > MOVE_CANCEL || Math.abs(e.clientY - sy) > MOVE_CANCEL)) cancelPress();
      return;
    }
    e.preventDefault();
    const after = dragAfterElement(bar, e.clientX);
    if (after == null) bar.appendChild(dragEl);
    else if (after !== dragEl) bar.insertBefore(dragEl, after);
  });

  const finish = (e) => {
    cancelPress();
    if (!dragging) return;
    dragging = false;
    dragEl?.classList.remove('smart-btn-dragging');
    dragEl = null;
    bar.style.touchAction = '';
    suppressClick = true;                    // eat the click that trails pointerup
    try { bar.releasePointerCapture(e.pointerId); } catch {}
    saveBarOrder([...bar.querySelectorAll('.smart-btn')].map((b) => b.dataset.key).filter(Boolean));
  };
  bar.addEventListener('pointerup', finish);
  bar.addEventListener('pointercancel', finish);

  // Capture-phase so a just-completed drag doesn't also fire the button's command.
  bar.addEventListener('click', (e) => {
    if (suppressClick) { e.stopPropagation(); e.preventDefault(); suppressClick = false; }
  }, true);
}

// ── Bar render ─────────────────────────────────────────────────────────────────
// Rebuild the smart bar from the live room. Called from parseZoneInfo on every
// look/move, so it always tracks the current room.
// `room`: the last look's text, parsed (parseZoneInfo). The pane is scanned when it shows the room; when something else
// holds it (the 3D view, a cockpit), the look was never put in it, and the bar is built from the look itself. Without
// that, a reconnect into a room already drawn in 3D left the bar with Search alone.
let lastRoom = null;
export function renderSmartBar(room = null) {
  if (room) lastRoom = room;
  const bar = document.getElementById('smart-bar');
  if (!bar) return;
  const pane = document.getElementById('area-content');
  const m = scanRoom(pane?.querySelector('.zone-name') || !lastRoom ? pane : lastRoom);

  // Curated buttons first, then an auto-generated one per unrecognized affordance.
  const nodes = [];
  for (const entry of CATALOG) {
    const node = entry.build(m);
    if (node) nodes.push(node);
  }
  nodes.push(...autoVerbNodes(m).filter(Boolean));

  // Player macros sit between the fixed anchors (Tablet/Inv) and the room's
  // context verbs — spliced in right after the leading run of accent anchors.
  // The "＋" add chip is pinned to the far left, ahead of Tablet.
  let anchorEnd = 0;
  while (anchorEnd < nodes.length && nodes[anchorEnd].accent) anchorEnd++;
  nodes.splice(anchorEnd, 0, ...buildMacroNodes());
  nodes.unshift({ label: '＋', macroAdd: true, onFire: openMacroManager });

  // Apply the player's saved custom order (drag-to-reorder), which overrides the
  // default positions above. Keys are stable per-identity; buttons not in the
  // saved order keep their natural relative order and trail the known ones.
  for (let i = 0; i < nodes.length; i++) nodes[i]._i = i;
  const order = loadBarOrder();
  if (order.length) {
    const idx = new Map(order.map((k, i) => [k, i]));
    nodes.sort((a, b) => {
      const ia = idx.has(nodeKey(a)) ? idx.get(nodeKey(a)) : Infinity;
      const ib = idx.has(nodeKey(b)) ? idx.get(nodeKey(b)) : Infinity;
      return (ia - ib) || (a._i - b._i);
    });
  }

  // While a macro is running, pin a Stop chip to the far left — added after the
  // custom-order sort so it's always the leftmost button and can't be dragged
  // away. It's the escape hatch, shown only when there's something to stop.
  if (isMacroRunning()) {
    nodes.unshift({ label: '■ Stop', macroStop: true, onFire: () => {
      if (abortMacros()) appendMsg('Stopping macros…', 'system');
    } });
  }

  // The tablet has just been issued (prologue, at the clone vat). Pinned leftmost
  // and after the custom-order sort for the same reason Stop is: it's a one-off
  // prompt, not a button anyone owns, so it can't be dragged away and it can't be
  // buried behind a room full of verbs.
  if (_tabletOffer) {
    nodes.unshift({ label: '▤ Tablet: show me', tabletOffer: true, onFire: takeTabletOffer });
  }

  bar.textContent = '';
  for (const node of nodes) {
    // Show the choice count on branches so "Open (3)" hints at the sheet.
    const opts = node.options ? node.options.filter(Boolean) : null;
    const btn = document.createElement('button');
    if (node.tabletOffer) btn.className = 'smart-btn smart-btn-tablet-offer';
    else if (node.macroStop) btn.className = 'smart-btn smart-btn-macro-stop';
    else if (node.macroAdd) btn.className = 'smart-btn smart-btn-accent smart-btn-macro-add';
    else if (node.macro) {
      btn.className = 'smart-btn smart-btn-macro';
      if (node.color) btn.style.setProperty('--macro-color', node.color);
    } else btn.className = node.accent ? 'smart-btn smart-btn-accent' : 'smart-btn';
    btn.dataset.key = nodeKey(node);
    if (node.title) btn.title = node.title;
    btn.textContent = opts && opts.length > 1 ? `${node.label} (${opts.length})` : node.label;
    btn.addEventListener('click', () => runNode(node));
    bar.appendChild(btn);
  }

  wireDragReorder(bar);

  // Collapse the row entirely when the room offers no actions.
  bar.classList.toggle('smart-bar-empty', nodes.length === 0);

  // Fade the overflowing edge so it's obvious the row scrolls (players swipe it
  // with a finger — no scrollbar). Wire scroll/resize once, then refresh now.
  if (!bar._scrollHintWired) {
    bar._scrollHintWired = true;
    bar.addEventListener('scroll', () => updateScrollHint(bar), { passive: true });
    window.addEventListener('resize', () => updateScrollHint(bar));
  }
  updateScrollHint(bar);
}

// Toggle edge-fade classes based on how far the bar is scrolled: fade the right
// while there's more to the right, the left once you've scrolled off the start.
function updateScrollHint(bar) {
  const max = bar.scrollWidth - bar.clientWidth;
  const x = bar.scrollLeft;
  bar.classList.toggle('can-scroll-left', x > 1);
  bar.classList.toggle('can-scroll-right', x < max - 1);
}
