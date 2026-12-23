// ── The sidebar: groups, suites, pins and the jump-to search ───────────────
// index.html holds the rows. Top to bottom the nav is Dashboard and Dev Log, the
// search box, your own block (pins, then the last few tools you used), then the
// folding groups (.nav-group[data-group]).
//
// A SUITE is one row that opens several panels as tabs: `data-suite` on the row,
// its panels in NAV_SUITES below. Each tab is an ordinary PANELS entry and stays
// one; the suite only says they share a row and a tab strip (#suite-tabs). A
// plugin's panel joins one with devPanel.navSuite in its manifest.
//
// A KEY names one thing you can open: a panel's nav key ('items', 'recipes'), a
// whole suite ('suite:nature'), or a link's element id ('link:nav-modelshop').
// Pins, recents and search results are lists of keys.
//
// navRefresh() is the one entry point for anything that changes which rows exist
// or show: the ops read-only toggle, plugin rows arriving, the MIS Fit reveal.
// navActivate() is the other, called when a panel opens (activatePanelNav).

// `find` is what else somebody might type. `panel` is the PANELS id to open when
// it isn't the key itself.
const NAV_SUITES = {
  crime: [{ key: 'emergency', label: '⚖ Crime', find: 'police precinct jail holding wanted fines esp security arbiter specter' }],
  nature: [
    { key: 'fauna', label: '🐦 Birds', find: 'animals wildlife fauna flock starlings season' },
    { key: 'thermals', label: '🌀 Thermals', find: 'air lift gliding hawks' },
  ],
  play: [
    { key: 'games', label: '🃏 Tables', find: 'games poker casino chess blinds' },
    { key: 'cards', label: '🎴 Cards', find: 'trading cards packs rarity' },
  ],
  crafting: [
    { key: 'recipes', label: '⚗ Recipes', find: 'crafting cooking synthesis station' },
    { key: 'scavenging', label: '🔦 Scavenging', find: 'loot tables search' },
    { key: 'foodlab', label: '🍳 Food Lab', find: 'kitchen cooking meals ingredients' },
  ],
  body: [
    { key: 'drugs', label: '💊 Drugs', find: 'chems addiction overdose withdrawal' },
    { key: 'mutations', label: '☢ Mutations', find: 'radiation' },
    { key: 'dreams', panel: 'dream_templates', label: '🌒 Unreality', find: 'dreams hallucinations presences transforms sleep' },
  ],
  scripting: [
    { key: 'scripts', label: '⎇ Scripts', find: 'graphs events' },
    { key: 'script-triggers', label: '⚡ Triggers', find: 'bindings events' },
  ],
  sound: [
    { key: 'audio', label: '🎵 Audio', find: 'music songs sfx instruments siren synth tracker rack ambient samples' },
    { key: 'sounds', label: '🔊 SoundScript', find: 'sound effects ambient text' },
  ],
  reference: [
    { key: 'tags', label: '🏷 Tags', find: 'supertags catalog' },
    { key: 'aliases', label: '⤴ Aliases', find: 'verbs commands shortcuts' },
  ],
};
const NAV_RECENT_SLOTS = 3;     // recents in the sidebar
const NAV_RECENT_MAX = 8;       // and in the empty search box

const navLoad = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const navStore = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
const navList = (k) => { const v = navLoad(k, []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; };
let _navPins = navList('devpanel-nav-pins');
let _navRecent = navList('devpanel-nav-recent');   // newest first
let _navSlots = navList('devpanel-nav-slots');     // the ones on show, each staying where it is
let _navKept = navList('devpanel-nav-kept');       // groups held open
let _navOpen = navLoad('devpanel-nav-open', null); // the one group open besides those
let _navKey = 'dashboard';      // what's on screen
let _navQuietKey = null;        // opened from your own block: leave the groups as they are
let _navQuery = '', _navSearching = false, _navPick = 0;
const _navTab = {};             // the tab each suite was last on

const navEl = () => document.getElementById('nav');
const navRows = () => [...navEl().querySelectorAll(':scope > .nav-item[data-panel], .nav-group .nav-item')];
// Hidden by ops mode or off localhost (display:none on the row), not by a fold.
function navRowShown(el) { return el.style.display !== 'none'; }
// A row's own words: a lock or a star may follow them.
function navRowLabel(el) { return ([...el.childNodes].find((n) => n.nodeType === 3 && n.textContent.trim())?.textContent || '').trim(); }
function navRowKey(el) { return el.dataset.suite ? `suite:${el.dataset.suite}` : el.dataset.panel || (el.id ? `link:${el.id}` : ''); }

// ── Suites ──
const navSuiteOf = (key) => Object.keys(NAV_SUITES).find((s) => NAV_SUITES[s].some((t) => t.key === key)) || null;
// On /admin a tab that can't save is out of sight until "show read-only" is on. A
// plugin's own tab isn't on that list either way, so it always shows.
function navTabReadOnly(t) { return !t.plugin && typeof opsPanelReadOnly === 'function' && opsPanelReadOnly(t.panel || t.key); }
function navTabShown(t) { return !navTabReadOnly(t) || localStorage.getItem('devpanel-ops-show-ro') === '1'; }
// Is every panel behind this row read-only on production? (bootstrap.js marks it.)
function navRowReadOnly(el) {
  return el.dataset.suite ? NAV_SUITES[el.dataset.suite].every(navTabReadOnly) : opsPanelReadOnly(el.dataset.panel);
}
// Put a panel in a suite. False if there's no such suite, so the caller can fall
// back to a row of its own. `secret` keeps it out of pins and recents.
function navAddTab(suite, tab) {
  if (!Object.hasOwn(NAV_SUITES, suite)) return false;
  if (!NAV_SUITES[suite].some((t) => t.key === tab.key)) NAV_SUITES[suite].push(tab);
  navRefresh();
  return true;
}
function navOpenSuite(suite) {
  const tabs = NAV_SUITES[suite].filter(navTabShown);
  const t = tabs.find((x) => x.key === _navTab[suite]) || tabs[0];
  if (t) showPanel(t.panel || t.key);
}

// ── Everything that can be opened ──
// { key, label, where, find, about, secret, el?, open() }: one a row, and one a tab.
function navTargets() {
  const out = [];
  const about = (id) => (typeof PANELS !== 'undefined' && PANELS[id] ? `${PANELS[id].title} ${PANELS[id].description || ''}` : '');
  for (const el of navRows()) {
    if (!navRowShown(el)) continue;
    const label = navRowLabel(el), group = el.closest('.nav-group')?.querySelector('.nav-group-name')?.textContent || '';
    if (el.dataset.suite) {
      out.push({ key: navRowKey(el), label, where: group, suite: true, el, open: () => navOpenSuite(el.dataset.suite) });
      for (const t of NAV_SUITES[el.dataset.suite]) if (navTabShown(t)) out.push({ ...t, where: label, about: about(t.panel || t.key), open: () => showPanel(t.panel || t.key) });
    } else out.push({ key: navRowKey(el), label, where: group, find: el.dataset.find, about: about(el.dataset.panel) || el.title, el, open: () => el.click() });
  }
  return out;
}
const navTarget = (key) => navTargets().find((t) => t.key === key) || null;
function navGo(key, quiet = false) {
  const t = navTarget(key);
  if (!t) return;
  _navQuietKey = quiet ? key : null;
  t.open();
  if (t.key.startsWith('link:')) _navQuietKey = null;
}

// ── What a panel opening does to the nav ──
function navActivate(key) {
  const suite = navSuiteOf(key), quiet = _navQuietKey !== null && [key, `suite:${suite}`].includes(_navQuietKey);
  _navQuietKey = null;
  _navKey = key;
  if (suite) _navTab[suite] = key;
  const row = navRows().find((el) => (suite ? el.dataset.suite === suite : el.dataset.panel === key));
  const group = row?.closest('.nav-group')?.dataset.group;
  if (group && !quiet && !_navKept.includes(group)) navSetOpen(group);
  navVisit(key);
  navRefresh();
}
function navVisit(key) {
  const t = navTarget(key);
  if (!t || t.secret || !t.where) return;    // (Dashboard and Dev Log are always on show)
  // A new one takes the place of whichever slot was used longest ago. The rest
  // stay put, or everything under them would move each time you clicked.
  if (!_navPins.includes(key) && !_navSlots.includes(key)) {
    if (_navSlots.length < NAV_RECENT_SLOTS) _navSlots.push(key);
    else {
      const age = (k) => { const i = _navRecent.indexOf(k); return i < 0 ? 99 : i; };
      _navSlots[_navSlots.reduce((w, k, i) => (age(k) > age(_navSlots[w]) ? i : w), 0)] = key;
    }
    navStore('devpanel-nav-slots', _navSlots);
  }
  _navRecent = [key, ..._navRecent.filter((k) => k !== key)].slice(0, NAV_RECENT_MAX);
  navStore('devpanel-nav-recent', _navRecent);
}

// ── Pins ──
function navTogglePin(key) {
  const t = navTarget(key);
  if (!t || t.secret || (!t.where && !_navPins.includes(key))) return;
  if (_navPins.includes(key)) _navPins = _navPins.filter((k) => k !== key);
  else { _navPins.push(key); _navSlots = _navSlots.filter((k) => k !== key); navStore('devpanel-nav-slots', _navSlots); }
  navStore('devpanel-nav-pins', _navPins);
  navRefresh();
}
function navStar(key) {
  const on = _navPins.includes(key), b = document.createElement('button');
  b.className = 'nav-star' + (on ? ' on' : '');
  b.title = on ? 'Unpin' : 'Pin to the top';
  b.setAttribute('aria-label', b.title);
  b.onclick = (e) => { e.preventDefault(); e.stopPropagation(); navTogglePin(key); };
  return b;
}
// The panel on screen, from the button in its header. A tab pins as itself.
function navPinCurrent() { navTogglePin(_navKey); }

// ── Groups ──
// One is open at a time, besides any you keep open.
function navSetOpen(id) { _navOpen = id; navStore('devpanel-nav-open', id); }
function navGroupIsOpen(g) { return _navOpen === g.dataset.group || _navKept.includes(g.dataset.group); }
function navToggleGroup(id) {
  const open = _navOpen === id || _navKept.includes(id);
  if (open) {
    if (_navOpen === id) navSetOpen(null);
    _navKept = _navKept.filter((k) => k !== id);
    navStore('devpanel-nav-kept', _navKept);
  } else navSetOpen(id);
  navRefresh();
}
function navKeepGroup(id) {
  if (_navKept.includes(id)) { _navKept = _navKept.filter((k) => k !== id); navSetOpen(id); } else { _navKept.push(id); if (_navOpen === id) navSetOpen(null); }
  navStore('devpanel-nav-kept', _navKept);
  navRefresh();
}

// ── Drawing it ──
function navLine(t, { on = false, where = false, star = true } = {}) {
  const el = document.createElement('div');
  el.className = 'nav-item nav-line' + (on ? ' active' : '');
  el.append(t.label);
  if (where && t.where) { const s = document.createElement('span'); s.className = 'nav-where'; s.textContent = t.where; el.append(s); }
  if (star && !t.secret && t.where) el.append(navStar(t.key));
  return el;
}
function navRefresh() {
  const nav = navEl();
  if (!nav) return;
  const suite = navSuiteOf(_navKey);
  nav.classList.toggle('nav-searching', _navSearching);
  nav.querySelectorAll('.nav-group').forEach((g) => {
    const id = g.dataset.group, head = g.querySelector('.nav-group-head');
    let name = head.querySelector('.nav-group-name');
    if (!name) {
      const label = head.textContent.trim(), keep = document.createElement('button'), n = document.createElement('span');
      name = document.createElement('span'); name.className = 'nav-group-name'; name.textContent = label;
      keep.className = 'nav-keep';
      keep.onclick = (e) => { e.stopPropagation(); navKeepGroup(id); };
      n.className = 'nav-group-count';
      head.replaceChildren(name, keep, n);
    }
    const rows = [...g.querySelectorAll('.nav-item')].filter(navRowShown), open = navGroupIsOpen(g), kept = _navKept.includes(id);
    g.style.display = rows.length ? '' : 'none';
    g.classList.toggle('open', open);
    head.title = open ? `Fold ${name.textContent}` : `Show ${name.textContent}`;
    head.querySelector('.nav-group-count').textContent = rows.length;
    const keep = head.querySelector('.nav-keep');
    keep.textContent = kept ? 'kept' : 'keep';
    keep.classList.toggle('on', kept);
    keep.title = kept ? 'Let this group fold when another opens' : 'Keep this group open when another opens';
  });
  for (const el of navRows()) {
    const on = el.dataset.suite ? el.dataset.suite === suite : !!el.dataset.panel && el.dataset.panel === _navKey;
    el.classList.toggle('active', on);
    if (!el.closest('.nav-group')) continue;
    el.querySelector('.nav-star')?.remove();
    el.append(navStar(navRowKey(el)));
    if (el.dataset.suite && !el.dataset.opsRo) el.title = NAV_SUITES[el.dataset.suite].filter((t) => navTabShown(t)).map((t) => t.label.replace(/^\S+\s/, '')).join(', ');
  }
  nav.querySelectorAll('.nav-group').forEach((g) => g.classList.toggle('has-active', !!g.querySelector('.nav-item.active')));
  navDrawMine();
  navDrawTabs(suite);
  if (_navSearching) navDrawResults();
}
function navDrawMine() {
  const box = document.getElementById('nav-mine');
  if (!box) return;
  const all = navTargets(), kids = [];
  const block = (title, keys) => {
    const ts = keys.map((k) => all.find((t) => t.key === k)).filter((t) => t && !t.secret);
    if (!ts.length) return;
    const h = document.createElement('div');
    h.className = 'nav-mine-head'; h.textContent = title;
    kids.push(h, ...ts.map((t) => { const el = navLine(t, { on: t.key === _navKey }); el.title = t.where; el.onclick = () => navGo(t.key, true); return el; }));
  };
  block('Pinned', _navPins);
  block('Recent', _navSlots.filter((k) => !_navPins.includes(k)));
  box.replaceChildren(...kids);
}
function navDrawTabs(suite) {
  const strip = document.getElementById('suite-tabs'), pin = document.getElementById('nav-pin-btn');
  if (strip) {
    const tabs = suite ? NAV_SUITES[suite].filter((t) => navTabShown(t) || t.key === _navKey) : [];
    strip.style.display = tabs.length > 1 ? '' : 'none';
    strip.replaceChildren(...tabs.map((t) => {
      const b = document.createElement('button');
      b.className = 'suite-tab' + (t.key === _navKey ? ' active' : '');
      b.textContent = t.label;
      if (navTabReadOnly(t) && typeof OPS_LOCK_SVG !== 'undefined') b.insertAdjacentHTML('beforeend', ' ' + OPS_LOCK_SVG);
      b.onclick = () => showPanel(t.panel || t.key);
      return b;
    }));
  }
  if (pin) {
    const t = navTarget(_navKey), on = _navPins.includes(_navKey);
    pin.style.display = t && t.where && !t.secret ? '' : 'none';
    pin.textContent = on ? '★ Pinned' : '☆ Pin';
    pin.title = on ? 'Take this out of your pinned tools' : 'Keep this at the top of the sidebar';
  }
}

// ── Search ──
// Best first: a name that starts with it, a name with it in, what else it's called,
// where it lives, then its description. Every word has to be somewhere.
function navSearch(query) {
  // (a suite is found by its tabs, each of which says which row it's in)
  const all = navTargets().filter((t) => !t.suite), q = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!q.length) return _navRecent.map((k) => all.find((t) => t.key === k)).filter((t) => t && !t.secret);
  const scored = [];
  all.forEach((t, i) => {
    const name = t.label.replace(/^[^\p{L}\p{N}]+/u, '').toLowerCase(), other = `${t.key} ${t.find || ''}`.toLowerCase(), where = (t.where || '').toLowerCase(), about = (t.about || '').toLowerCase();
    let sum = 0;
    for (const w of q) {
      const s = name.startsWith(w) ? 0 : name.split(/[^\p{L}\p{N}]+/u).some((x) => x.startsWith(w)) ? 1 : name.includes(w) ? 2 : other.split(/[\s:-]+/).some((x) => x.startsWith(w)) ? 3 : where.includes(w) ? 5 : new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[^\p{L}\p{N}]/gu, '\\$&')}`, 'u').test(about) ? 7 : null;
      if (s === null) return;
      sum += s;
    }
    scored.push({ t, s: sum, i });
  });
  return scored.sort((a, b) => a.s - b.s || a.i - b.i).slice(0, 12).map((x) => x.t);
}
let _navFound = [];
function navDrawResults() {
  const box = document.getElementById('nav-results');
  if (!box) return;
  _navFound = navSearch(_navQuery);
  _navPick = Math.max(0, Math.min(_navPick, _navFound.length - 1));
  const head = document.createElement('div');
  head.className = 'nav-mine-head';
  head.textContent = _navQuery ? (_navFound.length ? 'Tools' : 'No tool matches') : _navFound.length ? 'Recent' : 'Type a tool, or what it does';
  box.replaceChildren(head, ..._navFound.map((t, i) => {
    const el = navLine(t, { where: true, star: false });
    el.classList.toggle('nav-pick', i === _navPick);
    el.onclick = () => navChoose(i);
    return el;
  }));
}
function navChoose(i) {
  const t = _navFound[i];
  navEndSearch();
  if (t) navGo(t.key);
}
function navEndSearch() {
  const input = document.getElementById('nav-filter');
  _navQuery = ''; _navSearching = false; _navPick = 0;
  if (input) { input.value = ''; input.blur(); }
  navRefresh();
}
function navFilter(value) {
  _navQuery = String(value || '').trim();
  _navSearching = true; _navPick = 0;
  navRefresh();
}
function navFilterKey(e) {
  if (e.key === 'Escape') { e.preventDefault(); navEndSearch(); }
  else if (e.key === 'Enter') { e.preventDefault(); if (_navFound.length) navChoose(_navPick); }
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const n = _navFound.length;
    if (n) _navPick = (_navPick + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
    navDrawResults();
    document.querySelector('#nav-results .nav-pick')?.scrollIntoView({ block: 'nearest' });
  }
}

// Ctrl+K / Cmd+K from anywhere. On a phone the nav is a drawer, so open it first.
document.addEventListener('keydown', (e) => {
  if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k' || e.altKey || e.shiftKey) return;
  const input = document.getElementById('nav-filter');
  if (!input) return;
  e.preventDefault();
  const layout = document.getElementById('layout');
  if (layout && matchMedia('(max-width: 768px)').matches) layout.classList.add('nav-open');
  input.focus();
  input.select();
});
document.addEventListener('DOMContentLoaded', () => {
  const input = document.getElementById('nav-filter'), results = document.getElementById('nav-results');
  input?.addEventListener('focus', () => navFilter(input.value));
  input?.addEventListener('blur', () => { if (_navSearching) navEndSearch(); });
  // A press on a result mustn't take the focus, or the list is gone before the click.
  results?.addEventListener('mousedown', (e) => e.preventDefault());
  try { localStorage.removeItem('devpanel-nav-groups'); } catch {}   // the folds before 2026-12-22
  navRefresh();
});

Object.assign(window, { navToggleGroup, navRefresh, navFilter, navFilterKey, navOpenSuite, navPinCurrent });
