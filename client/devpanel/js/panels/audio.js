// Audio editor — procedural Web Audio playback (music/SFX/ambience). Separate
// from the existing Sounds panel (panels/sounds.js), which is the text-based
// gameplay Sound system. Never merge the two.
//
// Functional forms + instant local preview; the patch editor is the Rack sub-tab
// (panels/audio-rack.js), and a timeline editor is still to come. Preview buttons call window.AudioEngine
// directly against the browser's own AudioContext — no server round-trip.

// tv_fx is a broadcast's effects: the tv bus, through the effects sub-gain that
// AudioEngine.setTvBalance sets against the voice.
const AUDIO_CATEGORIES = ['ui', 'combat', 'cyberpunk', 'environment', 'tv', 'tv_fx', 'misc'];
const WAVEFORMS = ['square', 'sine', 'triangle', 'sawtooth', 'noise'];

// Mirrors MAX_CHANNELS in client/shared/audio-engine.js — the song player only
// renders the first 16 channels, so the tracker never authors past that.
const MAX_CHANNELS = 16;

// Known event names for the Events tab dropdown — users can also type custom ones.
const KNOWN_EVENTS = [
  'player.login', 'player.logout',
  'enemy.attacked', 'enemy.killed', 'player.death',
  'item.taken', 'item.dropped', 'device.tuned',
  'weather.rain', 'weather.storm', 'weather.clear', 'weather.snow', 'weather.thunder',
  'time.dawn', 'time.dusk', 'time.midnight',
  'quest.completed', 'zone.entered',
];

// Field whitelist per asset type, mirrors the column lists in plugins/audio/index.js's
// TABLES spec — used for both export (what to dump) and import (what to accept).
// Everything in this system is a JSON parameter object (waveform/ADSR/filter recipes,
// tracker patterns), never a recorded sample, so JSON is the only format that makes
// sense — there's no waveform data to import, just synth presets to share/back up.
const AUDIO_IMPORT_FIELDS = {
  instruments: ['name', 'category', 'waveform', 'config', 'enabled', 'sample_id'],
  songs: ['name', 'category', 'tempo', 'channels', 'loop_start', 'loop_end', 'instrument_ids', 'priority', 'enabled', 'channel_pan', 'swing'],
  sfx: ['name', 'category', 'priority', 'config', 'enabled'],
  ambient: ['name', 'category', 'priority', 'config', 'loop', 'enabled'],
  samples: ['name', 'category', 'priority', 'data', 'mime_type', 'base_note', 'loop_start', 'loop_end', 'snes_rate', 'snes_bits', 'echo_mix', 'config', 'enabled'],
};

let _audioTab = 'instruments';
let _audioData = { instruments: [], songs: [], sfx: [], ambient: [], events: [], samples: [] };
let _playingSongId = null;
// Which MOD-batch parent groups are expanded in the Instruments/Samples lists.
let _audioGroupsOpen = new Set();

// Voice Lab presets live in audio_instruments as category 'voice' rows (see
// voicelab.js), so they ship as content files with no table of their own. They
// aren't instruments: they're kept out of this tab, its song editor and Verify.
const _isVoicePreset = (r) => r?.category === 'voice';

function renderAudioPanel(data) {
  _audioData = {
    instruments: Array.isArray(data?.instruments) ? data.instruments.filter(r => !_isVoicePreset(r)) : [],
    songs: Array.isArray(data?.songs) ? data.songs : [],
    sfx: Array.isArray(data?.sfx) ? data.sfx : [],
    ambient: Array.isArray(data?.ambient) ? data.ambient : [],
    events: Array.isArray(data?.events) ? data.events : [],
    samples: Array.isArray(data?.samples) ? data.samples : [],
    // Overrides for the built-in client SFX catalog (poker + minigame procedural
    // cues). Kept as raw rows here; merged with the shipped defaults at render
    // time in the Sound Effects tab. Preserved across setAudioTab re-renders.
    interfaceSfx: Array.isArray(data?.interfaceSfx) ? data.interfaceSfx : [],
  };
  const panel = document.getElementById('list-panel');
  const tabs = [
    ['instruments', 'Instruments'],
    ['songs', 'Songs'],
    ['sfx', 'Sound Effects'],
    ['ambient', 'Ambient'],
    ['samples', 'Samples'],
    ['events', 'Event Routes'],
    // the patch editor (audio-rack.js): not a list, so it has no count
    ['rack', '🎛 Rack'],
  ];
  const tabBar = tabs.map(([key, label]) => `
    <button class="action-btn${_audioTab === key ? ' selected' : ''}" style="${_audioTab === key ? 'background:var(--accent);color:#000' : ''}" onclick="setAudioTab('${key}')">${label}${_audioData[key] ? ` (${_audioData[key].length})` : ''}</button>
  `).join('');

  panel.innerHTML = `
    <div class="panel-sticky-head" style="padding:10px 16px;border-bottom:2px solid var(--border);background:var(--bg2);display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center">
      <div style="display:flex;flex-wrap:wrap;gap:6px">${tabBar}</div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">
        <button class="action-btn" onclick="verifyAllAudio()" title="Re-fetch from the server, confirm every asset loads, and report any broken references or malformed configs">✔ Save &amp; Verify</button>
        <button class="action-btn danger" onclick="stopAllAudioPreviews()">⏹ Stop</button>
        ${_audioTab === 'rack' ? ''
          : _audioTab === 'samples'
          ? `<button class="action-btn" onclick="newAudioAsset('samples')">⬆ Upload Sample</button>`
          : _audioTab === 'events'
            ? `<button class="action-btn" onclick="newAudioAsset('events')">+ New Event Route</button>`
            : `<button class="action-btn" onclick="openAudioImportModal('${_audioTab}')">⬆ Load</button>
               ${_audioTab === 'songs' ? `<button class="action-btn" onclick="openModImportModal()">🎵 Import .MOD</button>` : ''}
               <button class="action-btn" onclick="newAudioAsset('${_audioTab}')">+ New ${tabs.find(t => t[0] === _audioTab)[1]}</button>`
        }
      </div>
    </div>
    <div id="audio-tab-body"></div>
  `;
  renderAudioTabBody();
}

function setAudioTab(tab) {
  _audioTab = tab;
  renderAudioPanel(_audioData);
}

function renderAudioTabBody() {
  const body = document.getElementById('audio-tab-body');
  const rows = _audioData[_audioTab];

  if (_audioTab === 'rack') { renderRack(body); return; }

  if (_audioTab === 'events') {
    if (!rows.length) { body.innerHTML = '<div style="padding:24px;color:var(--text-dim)">No event routes configured. Add one to map a game event to audio.</div>'; return; }
    const sfxMap = Object.fromEntries(_audioData.sfx.map(r => [r.id, r.name]));
    const ambMap = Object.fromEntries(_audioData.ambient.map(r => [r.id, r.name]));
    const songMap = Object.fromEntries(_audioData.songs.map(r => [r.id, r.name]));
    // Group rows by event_name so multiple routes per event are visible together
    const grouped = {};
    for (const r of rows) { (grouped[r.event_name] = grouped[r.event_name] || []).push(r); }
    const cells = Object.entries(grouped).map(([evName, evRows]) => {
      const routeRows = evRows.map((r, i) => {
        const parts = [];
        if (r.sfx_id) parts.push(`SFX: ${sfxMap[r.sfx_id] || r.sfx_id}`);
        if (r.ambient_id) parts.push(`Amb: ${ambMap[r.ambient_id] || r.ambient_id}`);
        if (r.song_id) parts.push(`Song: ${songMap[r.song_id] || r.song_id}`);
        if (r.sample_id) parts.push(`Sample: ${r.sample_id}`);
        const scope = r.scope === 'player' ? '🎧 player' : '📡 zone';
        const safeId = r.id.replace(/'/g, "\\'");
        return `<tr>
          <td style="color:var(--text-dim);font-size:11px;padding-left:${i === 0 ? '8px' : '24px'}">${i === 0 ? `<span style="font-weight:600;color:var(--text-bright)">${evName}</span>` : '↳ or'}</td>
          <td style="font-size:11px;color:${r.enabled !== 0 ? 'var(--text)' : 'var(--text-dim);text-decoration:line-through'}">${parts.join(' · ') || '(no audio assigned)'}</td>
          <td style="font-size:11px;color:var(--accent)">${scope}</td>
          <td style="text-align:right;white-space:nowrap">
            <button class="action-btn" style="font-size:10px;padding:3px 8px" onclick="editEventRoute('${safeId}')">✏</button>
            <button class="action-btn danger" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="deleteEventRoute('${safeId}')">✕</button>
          </td>
        </tr>`;
      }).join('');
      return routeRows;
    }).join('');
    body.innerHTML = `<table><thead><tr><th>Event</th><th>Audio</th><th>Scope</th><th></th></tr></thead><tbody>${cells}</tbody></table>`;
    return;
  }

  if (_audioTab === 'samples') {
    if (!rows.length) { body.innerHTML = '<div style="padding:24px;color:var(--text-dim)">No samples uploaded yet.</div>'; return; }
    const cells = _renderGrouped(rows, _sampleAudioRow, 4, 'samples');
    body.innerHTML = `<table><thead><tr><th>Name</th><th>Category</th><th>SNES</th><th></th></tr></thead><tbody>${cells}</tbody></table>`;
    return;
  }

  // Sound Effects: the DB-backed audio_sfx clips, then the built-in Interface /
  // Game SFX catalog (poker + minigame procedural cues) below.
  if (_audioTab === 'sfx') {
    const clips = rows.length
      ? `<table><thead><tr><th>Name</th><th>Category</th><th></th><th></th></tr></thead><tbody>${rows.map(r => _genericAudioRow(r, false)).join('')}</tbody></table>`
      : '<div style="padding:24px;color:var(--text-dim)">No SFX clips yet.</div>';
    body.innerHTML = clips + renderInterfaceSfxSection();
    return;
  }

  if (!rows.length) { body.innerHTML = '<div style="padding:24px;color:var(--text-dim)">Nothing here yet.</div>'; return; }

  // Instruments cluster MOD-import batches under their song; other tabs stay flat.
  const cells = _audioTab === 'instruments'
    ? _renderGrouped(rows, _genericAudioRow, 4, 'instruments')
    : rows.map(r => _genericAudioRow(r, false)).join('');

  body.innerHTML = `<table><thead><tr><th>Name</th><th>Category</th><th></th><th></th></tr></thead><tbody>${cells}</tbody></table>`;
}

function findAudioAsset(tab, id) { return _audioData[tab].find(r => r.id === id); }

// ── Interface / Game SFX (built-in catalog + DB overrides) ───────────────────
// Distinct from the audio_sfx clips above: these are the procedural cues shipped
// in client/shared/sfx-catalog.js (window.SFXCatalog) for the poker table and the
// hacking / lock minigames. The DB only stores overrides (/audio/interface-sfx);
// this section merges the shipped defaults with those and renders under the
// Sound Effects tab.

// Merged built-in-cue + DB-override list, cached at render time so the row
// buttons can preview/edit by id.
let _sfxEntries = [];

function mergeInterfaceSfx(overrides) {
  const defaults = [
    ...((window.SFXCatalog && window.SFXCatalog.defaults) ? window.SFXCatalog.defaults() : []),
    // Procedural generator TABLES — the real tuning surface for the material /
    // action audio system. Same override rows, same editor, same persistence.
    ...((window.ProceduralSFX && window.ProceduralSFX.defaults) ? window.ProceduralSFX.defaults() : []),
  ];
  const ovById = {};
  for (const r of (Array.isArray(overrides) ? overrides : [])) ovById[r.id] = r;
  return defaults.map(d => {
    const ov = ovById[d.id];
    let config = d.config;
    if (ov) { try { config = typeof ov.config === 'string' ? JSON.parse(ov.config) : (ov.config || d.config); } catch { config = d.config; } }
    return {
      id: d.id, group: d.group,
      name: ov && ov.name ? ov.name : d.name, defaultName: d.name,
      priority: ov && ov.priority != null ? ov.priority : d.priority, defaultPriority: d.priority,
      enabled: ov ? ov.enabled !== 0 : true,
      config, defaultConfig: d.config,
      overridden: !!ov,
    };
  });
}

function renderInterfaceSfxSection() {
  _sfxEntries = mergeInterfaceSfx(_audioData.interfaceSfx);
  if (!_sfxEntries.length) return '';
  const GROUP_LABELS = (window.SFXCatalog && window.SFXCatalog.GROUPS) || {};
  const sfxByGroup = {};
  for (const e of _sfxEntries) { (sfxByGroup[e.group] = sfxByGroup[e.group] || []).push(e); }
  const sfxSections = Object.keys(sfxByGroup).map(g => {
    const rows = sfxByGroup[g].map(e => `<tr>
      <td style="font-weight:600;color:${e.enabled ? 'var(--text-bright)' : 'var(--text-dim)'}">${e.name}${e.overridden ? ' <span style="font-size:9px;background:var(--accent);color:#000;padding:1px 5px;border-radius:2px;vertical-align:middle">EDITED</span>' : ''}</td>
      <td><code style="font-size:10px;color:var(--text-dim)">${e.id}</code></td>
      <td style="text-align:center;font-size:11px;color:var(--text-dim)">${e.priority}</td>
      <td style="text-align:center;font-size:11px;color:${e.enabled ? 'var(--green)' : 'var(--red)'}">${e.enabled ? 'on' : 'muted'}</td>
      <td style="text-align:right;white-space:nowrap">
        <button class="action-btn" style="font-size:10px;padding:3px 8px" onclick="previewSfx('${e.id}')" title="Play">▶</button>
        <button class="action-btn" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="editSfx('${e.id}')">✏</button>
        ${e.overridden ? `<button class="action-btn danger" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="resetSfx('${e.id}')" title="Reset to default">↺</button>` : ''}
      </td>
    </tr>`).join('');
    return `<div style="margin-bottom:12px">
      <div style="padding:5px 16px;background:var(--bg3);border-top:1px solid var(--border);border-bottom:1px solid var(--border)">
        <span style="font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:1px;color:var(--accent)">${GROUP_LABELS[g] || g}</span>
      </div>
      ${g === 'hockey' ? renderHockeyBoard(sfxByGroup[g]) : ''}
      <table><thead><tr><th>Cue</th><th>ID</th><th style="text-align:center;width:60px">Priority</th><th style="text-align:center;width:50px">State</th><th></th></tr></thead><tbody>${rows}</tbody></table>
    </div>`;
  }).join('');
  return `
    <div style="padding:10px 16px;border-top:2px solid var(--border);border-bottom:1px solid var(--border);background:var(--bg2);margin-top:8px">
      <div style="font-size:13px;font-weight:600;color:var(--accent);letter-spacing:1px;text-transform:uppercase">Interface / Game SFX</div>
      <div style="font-size:11px;color:var(--text-dim);margin-top:2px">${_sfxEntries.length} procedural cues — poker table &amp; the hacking / lock minigames. Edit the synth def; ▶ auditions it. Edits persist and reach every client.</div>
    </div>
    ${sfxSections}`;
}

function _sfxEntry(id) { return _sfxEntries.find(e => e.id === id); }

// ── The hockey sound board ───────────────────────────────────────────────────
// Over the hockey group: any patch at a chosen take and intensity, the moments of a game in
// sequence and all at once, the live crowd bed driven through its states, and a WAV of a
// patch rendered offline by this browser. It plays what the catalog plays (an edit saved
// here is what you hear). docs/systems-hockey-sound.md is the reference.
function renderHockeyBoard(entries) {
  if (!window.HockeySfx) return '';
  const opts = (entries || []).map(e => `<option value="${e.id}">${e.name}</option>`).join('');
  const btn = (label, js, title = '') => `<button class="action-btn" style="font-size:10px;padding:3px 9px" onclick="${js}" title="${title}">${label}</button>`;
  const states = Object.keys(window.HockeySfx.CROWD_STATES || {}).map(st => btn(st, `hkCrowd('state','${st}')`)).join(' ');
  return `<div style="padding:10px 16px;border-bottom:1px solid var(--border);display:grid;gap:8px;font-size:11px">
    <div style="color:var(--text-dim)">Sound board: a take of any patch, the moments of a game, and the live crowd. Takes are seeded, so a number is the same take every time.</div>
    <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center">
      <select id="hk-patch" style="max-width:260px">${opts}</select>
      <label>Take <input id="hk-seed" type="number" value="1" style="width:64px"></label>
      <label>Intensity <input id="hk-int" type="range" min="0" max="1" step="0.05" value="1" style="width:110px"></label>
      ${btn('▶ Play', 'hkPlay()')} ${btn('▶ Next take', 'hkPlay(1)')} ${btn('▶ Three takes', 'hkTakes()')} ${btn('⬇ WAV', 'hkWav()', 'Render this take offline and save it')}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="color:var(--text-dim)">Moments:</span>
      ${btn('A rush', "hkMoment('rush')")} ${btn('A goal', "hkMoment('goal')")} ${btn('A big hit', "hkMoment('hit')")} ${btn('End of a period', "hkMoment('period')")} ${btn('All at once', "hkMoment('all')", 'The busiest moment: horn, whistle, a check, the crowd and a scramble of contacts')}
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center"><span style="color:var(--text-dim)">Crowd:</span>
      ${btn('Start', "hkCrowd('start')")} ${states} ${btn('Gasp', "hkCrowd('gasp')")} ${btn('Cheer', "hkCrowd('cheer')")} ${btn('Celebrate', "hkCrowd('celebrate')")} ${btn('Duck', "hkCrowd('duck')")} ${btn('Stop', "hkCrowd('stop')")}
    </div>
  </div>`;
}
function _hkTake(id, seed, intensity) {
  const H = window.HockeySfx, def = window.SFXCatalog?.get ? window.SFXCatalog.get(id) : H.get(id);
  return def ? H.variant(def, seed, 1, intensity) : null;
}
function _hkFire(id, seed, intensity, gain) {
  const t = _hkTake(id, seed ?? ((Math.random() * 1e6) | 0), intensity ?? 1);
  if (!t) return;
  try { window.AudioEngine.init(); window.AudioEngine.playSfx(t, gain ?? 1); } catch { toast('Audio engine not ready', true); }
}
window.hkPlay = function (next) {
  const seedEl = document.getElementById('hk-seed');
  if (next) seedEl.value = (parseInt(seedEl.value, 10) || 0) + 1;
  _hkFire(document.getElementById('hk-patch').value, parseInt(seedEl.value, 10) || 0, parseFloat(document.getElementById('hk-int').value));
};
window.hkTakes = function () {
  const id = document.getElementById('hk-patch').value, base = parseInt(document.getElementById('hk-seed').value, 10) || 0;
  const gap = Math.max(0.35, (window.HockeySfx.get(id)?.config?.duration || 0.2) + 0.3);
  [0, 1, 2].forEach(k => setTimeout(() => _hkFire(id, base + k, parseFloat(document.getElementById('hk-int').value)), k * gap * 1000));
};
window.hkWav = async function () {
  const id = document.getElementById('hk-patch').value, seed = parseInt(document.getElementById('hk-seed').value, 10) || 0;
  const take = _hkTake(id, seed, parseFloat(document.getElementById('hk-int').value));
  const buf = take && await window.AudioEngine.renderSfx(take);
  if (!buf) { toast('This browser cannot render offline', true); return; }
  const url = URL.createObjectURL(new Blob([window.AudioEngine.wavBytes(buf)], { type: 'audio/wav' }));
  const a = document.createElement('a'); a.href = url; a.download = `${id}-take${seed}.wav`; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
};
// The moments, as the rink sequences them: [seconds, patch, intensity] and crowd calls.
const HK_MOMENTS = {
  rush: [[0, 'hk-faceoff-drop'], [0.25, 'hk-stick-hit'], [0.7, 'hk-skate-turn', 0.8], [1.0, 'hk-pass'], [1.3, 'hk-puck-stick'], [1.75, 'hk-boards', 0.9], [2.1, 'hk-skate-stop', 0.8],
    [2.4, 'hk-puck-stick-hard'], [2.75, 'hk-shot-wrist'], [2.95, 'hk-pad-save'], [3.6, 'hk-whistle-short']],
  goal: [[0, 'hk-pass'], [0.35, 'hk-puck-slap'], [0.5, 'hk-net'], [0.55, 'hk-goal-horn'], [0.55, 'crowd:duck'], [0.75, 'crowd:celebrate']],
  hit: [[0, 'hk-skate-turn'], [0.45, 'hk-check-boards'], [0.55, 'crowd:cheer'], [1.5, 'hk-whistle']],
  period: [[0, 'hk-whistle'], [0.7, 'hk-period-horn'], [0.7, 'crowd:duck']],
  all: [[0, 'hk-goal-horn'], [0.02, 'hk-whistle-short'], [0.1, 'hk-check-boards'], [0.2, 'crowd:celebrate'],
    ...['hk-puck-stick-hard', 'hk-boards-hard', 'hk-stick-hit', 'hk-puck-stick', 'hk-boards', 'hk-pass', 'hk-skate-stop', 'hk-puck-body'].map((id, k) => [0.05 + k * 0.05, id, 1, 0.6])],
};
let _hkCrowd = null;
window.hkCrowd = function (what, arg) {
  const H = window.HockeySfx;
  if (!_hkCrowd && what !== 'stop') { try { window.AudioEngine.init(); } catch {} _hkCrowd = H.crowdBed(); if (!_hkCrowd) { toast('Audio engine not ready', true); return; } _hkCrowd.start().setState('active'); }
  if (!_hkCrowd) return;
  if (what === 'state') _hkCrowd.setState(arg);
  else if (what === 'duck') _hkCrowd.duck(5, 0.6);
  else if (what === 'stop') { _hkCrowd.stop(); _hkCrowd = null; }
  else if (what !== 'start') _hkCrowd[what]();
};
window.hkMoment = function (name) {
  for (const [t, what, intensity, gain] of HK_MOMENTS[name] || []) {
    setTimeout(() => {
      if (what.startsWith('crowd:')) window.hkCrowd(what.slice(6));
      else _hkFire(what, null, intensity ?? 1, gain ?? 1);
    }, t * 1000);
  }
};

// Play a synth def through the shared audio engine — a click is a valid gesture
// to unlock the AudioContext. Priority + config come from the entry (or a live
// edit passed as configOverride from the modal preview).
function _playSfxDef(entry, configOverride) {
  const def = { id: entry.id, category: entry.category || 'sfx', priority: entry.priority || 5, config: configOverride || entry.config };
  try { window.AudioEngine && window.AudioEngine.init && window.AudioEngine.init(); window.AudioEngine.playSfx(def); }
  catch { toast('Audio engine not ready', true); }
}

function previewSfx(id) {
  const e = _sfxEntry(id);
  if (e) _playSfxDef(e);
}

async function resetSfx(id) {
  const e = _sfxEntry(id);
  if (!e) return;
  if (!(await dpConfirm(`Reset "${e.name}" to its built-in default? Your edits will be lost.`, { danger: true }))) return;
  const r = await API(`/audio/interface-sfx/${id}`, 'DELETE');
  if (r?.error) { toast(r.error, true); return; }
  toast('Reset to default');
  loadPanel('audio');
}

// Edit an interface SFX cue with the SAME multi-layer editor the audio_sfx clips
// use (openAudioModal's 'sfx' branch), so both tables share one sound editor.
// The only differences are the header (catalog id + group are fixed, no category)
// and the save path (/audio/interface-sfx, body { name, grp, priority, enabled,
// config }). Reuses the layer machinery + _previewSfxForm via the same field ids.
function editSfx(id) {
  const e = _sfxEntry(id);
  if (!e) return;
  document.querySelector('#generic-modal .modal-card').style.width = '';
  const modal = document.getElementById('generic-modal');
  const GROUP_LABELS = (window.SFXCatalog && window.SFXCatalog.GROUPS) || {};
  document.getElementById('modal-title').textContent = `Edit SFX: ${e.name}`;
  _sfxInitLayers(e.config);
  document.getElementById('modal-body').innerHTML = `
    <div style="display:grid;grid-template-columns:2fr 1fr 1fr;gap:12px;margin-bottom:6px">
      <div class="field"><label>Name</label><input id="am-name" value="${(e.name || '').replace(/"/g, '&quot;')}"></div>
      <div class="field"><label>Priority (1-10)${_help('When too many sounds play at once, lower-priority SFX are dropped first (voice-stealing).')}</label><input id="am-priority" type="number" min="1" max="10" value="${e.priority}"></div>
      <div class="field"><label>Duration (sec)${_help('Total length of the SFX; layers play within this window.')}</label><input id="am-sfx-duration" type="number" step="0.05" min="0.05" value="${e.config?.duration ?? 0.4}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 2fr;gap:12px;margin-bottom:6px">
      <div class="field"><label>Retro rate (Hz)${_help('Sample-and-hold: each sample held for 1/rate of a second, the grit of an 8–16 kHz cartridge sample. 0 is off. The output rate never changes.')}</label><input id="am-retro-rate" type="number" step="500" min="0" value="${e.config?.retro?.rate ?? 0}"></div>
      <div class="field"><label>Retro bits${_help('Rounds what is held to this many bits, relative to the cue\'s own full scale (8 is gritty, 10 mild). 0 is off.')}</label><input id="am-retro-bits" type="number" step="1" min="0" max="16" value="${e.config?.retro?.bits ?? 0}"></div>
    </div>
    <div style="font-size:11px;color:var(--text-dim);margin-bottom:12px">
      <code style="color:var(--text-dim)">${e.id}</code> · group <span style="color:var(--accent)">${GROUP_LABELS[e.group] || e.group}</span> · built-in default priority ${e.defaultPriority}. Use ↺ in the list to discard edits.
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
      <span style="font-size:11px;font-weight:600;color:var(--accent);letter-spacing:1px;text-transform:uppercase">Layers</span>
      <button class="action-btn" style="font-size:10px;padding:3px 10px" onclick="_sfxAddLayer()">+ Add Layer</button>
    </div>
    <div id="sfx-layers-container"></div>
    <div class="field" style="display:flex;align-items:center;gap:14px;margin-top:10px">
      <button type="button" class="action-btn" id="am-preview" style="padding:4px 14px" title="Play the full multi-layer sound with the current unsaved values">▶ Preview</button>
      <span><input type="checkbox" id="am-enabled" ${e.enabled ? 'checked' : ''}>
      <label for="am-enabled" style="margin:0;cursor:pointer">Enabled <span style="color:var(--text-dim);font-weight:400">(uncheck to mute this cue for everyone)</span></label></span>
    </div>`;
  _sfxRenderLayers();
  document.getElementById('am-preview').onclick = _previewSfxForm;
  document.getElementById('modal-save').onclick = async () => {
    const layers = _sfxReadAllLayers();
    const duration = parseFloat(document.getElementById('am-sfx-duration').value) || 0.4;
    const config = layers.length === 1 ? { ...layers[0], duration } : { layers, duration };
    const retro = _sfxReadRetro();
    if (retro) config.retro = retro;
    const body = {
      name: document.getElementById('am-name').value.trim() || e.defaultName,
      grp: e.group,
      priority: parseInt(document.getElementById('am-priority').value) || e.defaultPriority,
      enabled: document.getElementById('am-enabled').checked,
      config,
    };
    const r = await API(`/audio/interface-sfx/${id}`, 'PUT', body);
    if (r?.error) { toast(r.error, true); return; }
    toast('SFX saved');
    closeModal();
    loadPanel('audio');
  };
  modal.style.display = 'flex';
}

// ── MOD-batch grouping (Instruments / Samples lists) ─────────────────────────
// A .MOD import creates one instrument + sample per used module sample, all named
// `<song>_iNN` / `<song>_sNN`, plus a song named `<song>`. Rather than let 20 of
// them flood the flat list, cluster each batch under a collapsible parent row
// named after the owning song. Rows that don't match the pattern — or whose parent
// song no longer exists — render inline exactly as before. Display-only: grouping
// is derived from the naming convention, nothing is stored.
function _groupParent(name, songNames) {
  const m = /^(.+)_[is]\d+$/.exec(name || '');
  return (m && songNames.has(m[1])) ? m[1] : null;
}
function toggleAudioGroup(key) {
  if (_audioGroupsOpen.has(key)) _audioGroupsOpen.delete(key); else _audioGroupsOpen.add(key);
  renderAudioTabBody();
}
// Emit tbody HTML with batches (≥2 members) folded under a parent header. All
// song-batch groups are emitted first (together, alphabetical), then every
// singleton / non-matching row (together, in the list's own order) — so grouped
// songs and individual assets never interleave, regardless of the incoming sort.
function _renderGrouped(rows, renderRow, colspan, noun) {
  const songNames = new Set(_audioData.songs.map(s => s.name));
  const groups = new Map();
  for (const r of rows) { const k = _groupParent(r.name, songNames); if (k) (groups.get(k) || groups.set(k, []).get(k)).push(r); }

  let html = '';
  // 1. All real batches (≥2 members) first, grouped, sorted by song name.
  const batchKeys = [...groups.keys()].filter(k => groups.get(k).length >= 2).sort((a, b) => a.localeCompare(b));
  for (const key of batchKeys) {
    const members = groups.get(key);
    const open = _audioGroupsOpen.has(key);
    const safe = key.replace(/'/g, "\\'");
    html += `<tr class="audio-group-hdr" onclick="toggleAudioGroup('${safe}')" style="cursor:pointer;background:var(--bg2)">
      <td colspan="${colspan}" style="font-weight:600;color:var(--text-bright)">
        <span style="display:inline-block;width:14px;color:var(--accent)">${open ? '▾' : '▸'}</span>🎵 ${key}
        <span style="color:var(--text-dim);font-weight:400;font-size:11px">(${members.length} ${noun})</span>
      </td></tr>`;
    if (open) html += members.map(m => renderRow(m, true)).join('');
  }
  // 2. Then every ungrouped row (singletons + non-matching), in the list's order.
  const batched = new Set(batchKeys);
  for (const r of rows) {
    const key = _groupParent(r.name, songNames);
    if (key && batched.has(key)) continue;
    html += renderRow(r, false);
  }
  return html;
}

// Row renderers, shared by the flat and grouped paths. `indent` nudges the name
// cell right when the row sits under a parent header.
function _genericAudioRow(r, indent) {
  const extra = _audioTab === 'instruments'
    ? (r.sample_id ? `sample: ${_audioData.samples.find(s => s.id === r.sample_id)?.name || r.sample_id}` : r.waveform)
    : _audioTab === 'songs' ? `${r.tempo || 120} BPM`
    : `priority ${r.priority ?? 5}`;
  return `<tr>
    <td style="font-weight:600;color:${r.enabled !== 0 ? 'var(--text-bright)' : 'var(--text-dim)'}${indent ? ';padding-left:26px' : ''}">${r.name}</td>
    <td><span style="font-size:10px;background:var(--bg3);padding:2px 6px;border-radius:2px;color:var(--accent)">${r.category}</span></td>
    <td style="font-size:11px;color:var(--text-dim)">${extra}</td>
    <td style="text-align:right;white-space:nowrap">
      <button class="action-btn${_audioTab === 'songs' && r.id === _playingSongId ? ' danger' : ''}" style="font-size:10px;padding:3px 8px" onclick="previewAudioAsset('${_audioTab}','${r.id}')">${_audioTab === 'songs' && r.id === _playingSongId ? '⏹' : '▶'}</button>
      <button class="action-btn" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="editAudioAsset('${_audioTab}','${r.id}')">✏</button>
      ${['sfx', 'instruments', 'ambient'].includes(_audioTab) ? `<button class="action-btn" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="openInRack('${_audioTab}','${r.id}')" title="Open in the Rack">🎛</button>` : ''}
      <button class="action-btn" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="exportAudioAsset('${_audioTab}','${r.id}')" title="Export as JSON">⬇</button>
      <button class="action-btn danger" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="deleteAudioAsset('${_audioTab}','${r.id}','${r.name.replace(/'/g, "\\'")}')">✕</button>
    </td>
  </tr>`;
}
function _sampleAudioRow(r, indent) {
  return `<tr>
    <td style="font-weight:600;color:${r.enabled !== 0 ? 'var(--text-bright)' : 'var(--text-dim)'}${indent ? ';padding-left:26px' : ''}">${r.name}</td>
    <td><span style="font-size:10px;background:var(--bg3);padding:2px 6px;border-radius:2px;color:var(--accent)">${r.category}</span></td>
    <td style="font-size:11px;color:var(--text-dim)">${r.snes_bits === 0 ? 'full quality' : `${r.snes_rate || 16000}Hz · ${r.snes_bits ?? 8}-bit`}${r.echo_mix > 0 ? ' · echo' : ''}</td>
    <td style="text-align:right;white-space:nowrap">
      <button class="action-btn" style="font-size:10px;padding:3px 8px" onclick="previewAudioAsset('samples','${r.id}')">▶</button>
      <button class="action-btn" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="editAudioAsset('samples','${r.id}')">✏</button>
      <button class="action-btn" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="exportAudioAsset('samples','${r.id}')" title="Export as JSON">⬇</button>
      <button class="action-btn danger" style="font-size:10px;padding:3px 8px;margin-left:4px" onclick="deleteAudioAsset('samples','${r.id}','${r.name.replace(/'/g, "\\'")}')">✕</button>
    </td>
  </tr>`;
}

// Build the id→instrument map the song player expects, attaching each
// sample-backed instrument's `_sampleDef` (from the loaded samples metadata) so
// preview plays the actual sample rather than falling back to a synth waveform.
// Mirrors the server's resolveSongInstruments in plugins/audio/index.js.
function _resolveInstrumentsById(instrumentIds) {
  const map = {};
  for (const id of (instrumentIds || [])) {
    const inst = _audioData.instruments.find(i => i.id === id);
    if (!inst) continue;
    const copy = { ...inst };
    if (inst.sample_id) {
      const smp = _audioData.samples.find(s => s.id === inst.sample_id);
      if (smp) copy._sampleDef = smp;
    }
    map[id] = copy;
  }
  return map;
}

// ── Preview (local-only, no server round-trip) ──────────────────────────────
//
// A preview plays on the bus the cue plays on in the game, so a tv cue answers
// the TV slider and picks up the TV's reverb send, and a ui cue stays dry. They
// all used to preview on sfx. An instrument only ever plays inside a song, so it
// previews on the music bus.
function _previewCategory(tab, category) {
  if (tab === 'instruments') return 'music';
  return category || 'sfx';
}

function previewAudioAsset(tab, id) {
  window.AudioEngine?.init();
  const row = findAudioAsset(tab, id);
  if (!row) return;
  if (tab === 'sfx') window.AudioEngine.playSfx(row);
  else if (tab === 'samples') window.AudioEngine.playSample(row);
  else if (tab === 'instruments') window.AudioEngine.playSfx({ priority: 5, category: _previewCategory('instruments'), config: { ...(row.config || {}), waveform: row.waveform, freq: 440, duration: 0.6 } });
  else if (tab === 'ambient') { window.AudioEngine.loopSound(row); setTimeout(() => window.AudioEngine.stopLoop(row.id), 4000); }
  else if (tab === 'songs') {
    if (_playingSongId === id) {
      stopAllAudioPreviews();
      return;
    }
    _playingSongId = id;
    renderAudioTabBody();
    window.AudioEngine.playMusic({ ...row, _instrumentsById: _resolveInstrumentsById(row.instrument_ids) });
  }
}

// Halts whatever a Preview button started: the looping song player and any
// ambient loop preview (SFX one-shots are too short to need stopping, and
// free themselves on their own envelope/timeout already).
function stopAllAudioPreviews() {
  window.AudioEngine?.stopMusic();
  window.AudioEngine?.stop('ambience');
  _playingSongId = null;
  renderAudioTabBody();
}

// ── Save & Verify (health check, not a persistence path) ─────────────────────
// Assets already persist on their own forms. This button reassures the user that
// everything the server holds is actually LOADABLE: it re-fetches all six lists,
// confirms the in-memory view matches the server (counts + ids per category),
// then validates every instrument / sfx / ambient / song for the failure modes
// that would make it silently break at play time — missing sample refs, missing
// instrument refs, and malformed config objects. Reports a summary toast.
function _isPlainConfig(c) { return c && typeof c === 'object' && !Array.isArray(c); }

// Validate one synth-config object (instrument / ambient / a single sfx layer).
// Returns a short problem string, or null if it looks well-formed.
function _configProblem(cfg) {
  if (cfg == null) return null; // empty config is legal (pure defaults)
  if (!_isPlainConfig(cfg)) return "config isn't an object";
  if (cfg.adsr != null && !_isPlainConfig(cfg.adsr)) return "adsr isn't an object";
  if (cfg.filter != null && !_isPlainConfig(cfg.filter)) return "filter isn't an object";
  if (cfg.layers != null && !Array.isArray(cfg.layers)) return "layers isn't an array";
  return null;
}

async function verifyAllAudio() {
  toast('Verifying audio…');
  let fresh;
  try {
    const [instruments, songs, sfx, ambient, events, samples] =
      await Promise.all(['instruments', 'songs', 'sfx', 'ambient', 'events', 'samples'].map(t => API(`/audio/${t}`)));
    fresh = { instruments: Array.isArray(instruments) ? instruments.filter(r => !_isVoicePreset(r)) : instruments, songs, sfx, ambient, events, samples };
  } catch (e) { toast(`Verify failed to fetch: ${e.message}`, true); return; }

  const problems = [];
  let verified = 0;

  // (a) In-memory view vs. server: flag any category whose count or id-set drifted
  //     (someone else edited, or a local list is stale).
  for (const cat of ['instruments', 'songs', 'sfx', 'ambient', 'events', 'samples']) {
    const srv = Array.isArray(fresh[cat]) ? fresh[cat] : [];
    const mem = _audioData[cat] || [];
    if (srv.length !== mem.length) problems.push(`${cat}: view shows ${mem.length}, server has ${srv.length} (refresh)`);
    else {
      const srvIds = new Set(srv.map(r => r.id));
      if (mem.some(r => !srvIds.has(r.id))) problems.push(`${cat}: local list has ids the server doesn't (refresh)`);
    }
  }

  const sampleIds = new Set((fresh.samples || []).map(s => s.id));
  const instIds = new Set((fresh.instruments || []).map(i => i.id));

  // (b) Load-check each asset for the refs/shape that would break it at play time.
  for (const inst of (fresh.instruments || [])) {
    const p = _configProblem(inst.config);
    if (p) problems.push(`instrument "${inst.name}": ${p}`);
    else if (inst.sample_id && !sampleIds.has(inst.sample_id)) problems.push(`instrument "${inst.name}": missing sample ref`);
    else verified++;
  }
  for (const s of (fresh.sfx || [])) {
    const layers = Array.isArray(s.config?.layers) ? s.config.layers : [s.config];
    const bad = layers.map(_configProblem).find(Boolean);
    if (bad) problems.push(`sfx "${s.name}": ${bad}`); else verified++;
  }
  for (const a of (fresh.ambient || [])) {
    const p = _configProblem(a.config);
    if (p) problems.push(`ambient "${a.name}": ${p}`); else verified++;
  }
  for (const song of (fresh.songs || [])) {
    if (!Array.isArray(song.channels) || !song.channels.length) { problems.push(`song "${song.name}": no channels`); continue; }
    const missing = (song.instrument_ids || []).filter(id => !instIds.has(id));
    if (missing.length) problems.push(`song "${song.name}": ${missing.length} missing instrument ref(s)`);
    else verified++;
  }

  if (problems.length) {
    // Cap the toast so a mass failure doesn't flood the screen.
    const shown = problems.slice(0, 6).join(' · ');
    const more = problems.length > 6 ? ` · +${problems.length - 6} more` : '';
    toast(`${verified} sounds verified, ${problems.length} problem(s): ${shown}${more}`, true);
  } else {
    toast(`All ${verified} sounds verified — everything loads.`);
  }
}

// ── Live preview from unsaved form values ────────────────────────────────────
// Each of these reads the CURRENT edit-modal fields (via the same read* helpers
// the Save path uses) and plays the result through AudioEngine without touching
// the DB — so the user can tweak a field and immediately hear it. Wired to the
// "▶ Preview" button injected into the instrument / ambient / sfx editors.
function _previewInstrumentForm() {
  window.AudioEngine?.init();
  const waveform = document.getElementById('am-wave')?.value || 'square';
  const sampleId = document.getElementById('am-sample')?.value || '';
  const cfg = readInstrumentLikeConfig('am');
  // Sample-backed instruments preview through the real sample; synth ones play a
  // fixed 440Hz test tone shaped by the current ADSR/filter/etc.
  if (sampleId) {
    const smp = _audioData.samples.find(s => s.id === sampleId);
    if (smp) { window.AudioEngine.playSample({ ...smp, config: { ...(smp.config || {}), ...cfg } }); return; }
  }
  window.AudioEngine.playSfx({ priority: 9, category: _previewCategory('instruments'), config: { ...cfg, waveform, freq: 440, duration: 0.6 } });
}

function _previewAmbientForm() {
  window.AudioEngine?.init();
  const extra = { waveform: document.getElementById('am-wave')?.value || 'square', freq: parseFloat(document.getElementById('am-freq')?.value) || 440 };
  const send = _readSend();
  const row = { id: '_ambient_preview', category: _previewCategory('ambient', document.getElementById('am-cat')?.value), priority: 1, loop: 1,
    config: { ...readInstrumentLikeConfig('am', extra), ...(send != null ? { send } : {}) } };
  window.AudioEngine.loopSound(row);
  setTimeout(() => window.AudioEngine.stopLoop(row.id), 4000);
}

function _previewSfxForm() {
  window.AudioEngine?.init();
  const layers = _sfxReadAllLayers();
  const duration = parseFloat(document.getElementById('am-sfx-duration')?.value) || 0.4;
  const config = _sfxConfig(layers, duration);
  const retro = _sfxReadRetro();
  if (retro) config.retro = retro;
  window.AudioEngine.playSfx({ priority: 9, category: _previewCategory('sfx', document.getElementById('am-cat')?.value), config });
}

// The cue-level reverb send from the SFX and ambient forms. Blank means the bus
// decides, as every cue did before sends existed.
function _readSend() {
  const e = document.getElementById('am-send');
  if (!e || e.value.trim() === '') return null;
  const v = parseFloat(e.value);
  return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null;
}

// An SFX row's config from its layers. A cue-level key the form doesn't own (a
// send, a sparkle list) is carried from the row the form was opened with.
let _sfxCuePrev = {};
function _sfxConfig(layers, duration) {
  const cue = { ..._sfxCuePrev };
  delete cue.layers; delete cue.duration; delete cue.send;
  const send = _readSend();
  // A one-layer cue IS its layer, so its cue keys already ride on layers[0].
  const base = layers.length === 1 ? { ...layers[0] } : { ...cue, layers };
  delete base.send; delete base.duration;
  return { ...base, duration, ...(send != null ? { send } : {}) };
}

// The cue's retro stage (sample-and-hold rate and bit depth; see AudioEngine's retroStage),
// read from the editor when it shows the fields: null when both are off.
function _sfxReadRetro() {
  const rate = parseFloat(document.getElementById('am-retro-rate')?.value), bits = parseFloat(document.getElementById('am-retro-bits')?.value);
  if (!(rate > 0) && !(bits > 0)) return null;
  return { ...(rate > 0 ? { rate } : {}), ...(bits > 0 ? { bits } : {}) };
}

// ── Import / Export (JSON presets — never real audio files, see note above) ──

function exportAudioAsset(tab, id) {
  const row = findAudioAsset(tab, id);
  if (!row) return;
  const data = {};
  for (const f of AUDIO_IMPORT_FIELDS[tab]) data[f] = row[f];
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${tab}_${row.name.replace(/[^a-z0-9_-]/gi, '_')}.amp`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function openAudioImportModal(tab) {
  const modal = document.getElementById('generic-modal');
  document.getElementById('modal-title').textContent = `Load ${tab} preset(s)`;
  document.getElementById('modal-body').innerHTML = `
    <div class="field"><label>Upload .json file <span style="color:var(--text-dim);font-weight:400">(exported from this panel, or hand-written)</span></label>
      <input type="file" id="ai-file" accept=".amp,.json,application/json">
    </div>
    <div class="field" style="margin-top:10px"><label>...or paste JSON <span style="color:var(--text-dim);font-weight:400">(a single preset object, or an array of presets)</span></label>
      <textarea id="ai-json" rows="10" style="resize:vertical;font-family:monospace;font-size:11px" placeholder='{"name": "my_sound", "category": "misc", "config": {...}}'></textarea>
    </div>`;
  document.getElementById('ai-file').addEventListener('change', (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { document.getElementById('ai-json').value = reader.result; };
    reader.readAsText(file);
  });
  const saveBtn = document.getElementById('modal-save');
  saveBtn.textContent = 'Import';
  saveBtn.onclick = async () => {
    let parsed;
    try { parsed = JSON.parse(document.getElementById('ai-json').value); }
    catch { toast('Invalid JSON', true); return; }
    const items = Array.isArray(parsed) ? parsed : [parsed];
    const fields = AUDIO_IMPORT_FIELDS[tab];
    let imported = 0;
    const emptySongs = [];
    for (const item of items) {
      if (!item?.name) continue;
      // A song with no channels is unplayable (the AMP player filters it out) — reject
      // it here rather than creating a dead row that can never sound.
      if (tab === 'songs' && !(Array.isArray(item.channels) && item.channels.length > 0)) {
        emptySongs.push(item.name);
        continue;
      }
      const body = {};
      for (const f of fields) if (item[f] !== undefined) body[f] = item[f];
      // Always create new rows on import — never carries the source id across,
      // so importing can't silently overwrite an existing asset by id collision.
      const r = await API(`/audio/${tab}`, 'POST', body);
      if (!r?.error) imported++;
    }
    if (emptySongs.length) toast(`Rejected ${emptySongs.length} song(s) with no channels: ${emptySongs.join(', ')}`, true);
    toast(`Imported ${imported} of ${items.length} preset(s)`, imported < items.length);
    closeModal();
    loadPanel('audio');
  };
  modal.style.display = 'flex';
}

// ── ProTracker .MOD import ─────────────────────────────────────────────────
// Parsing lives in the shared client/shared/mod-parser.js (window.ModParser),
// reused by the game client's AMP jukebox. This panel drives that parser and
// persists the result to the DB library: one sample + instrument per used module
// sample, then a song from the pattern data. Only 31-sample tagged MODs are
// supported; channels past MAX_CHANNELS are dropped.

async function _modImport(buf, fileName) {
  let mod;
  try { mod = window.ModParser.parseMod(buf); }
  catch (e) { toast(e.message, true); return; }

  const base = window.ModParser.modSanitize(mod.title, window.ModParser.modSanitize(fileName.replace(/\.mod$/i, ''), 'mod'));

  // 1. One sample + instrument per used MOD sample; map MOD index → instrument id.
  const usedIdx = new Set();
  for (const ch of mod.channels) for (const st of ch) {
    if (st && typeof st.instrument === 'string' && st.instrument[0] === 'S') usedIdx.add(parseInt(st.instrument.slice(1), 10));
  }

  const instByModIdx = {};
  let sampleFails = 0;
  for (const idx of usedIdx) {
    const s = mod.samples[idx - 1];
    if (!s?.pcm || s.pcm.length === 0) { sampleFails++; continue; }
    const looped = s.repeatLen > 2;
    const detune = s.finetune ? Math.round(s.finetune * 12.5) : 0;   // ~1/8 semitone per unit
    const sr = await API('/audio/samples', 'POST', {
      name: `${base}_s${String(idx).padStart(2, '0')}`, category: 'misc', priority: 5,
      data: window.ModParser.pcm8ToWavBase64(s.pcm, window.ModParser.C2_RATE), mime_type: 'audio/wav',
      base_note: window.ModParser.C2_MIDI, snes_rate: 16000, snes_bits: 8, echo_mix: 0,
      loop_start: looped ? s.repeatStart / window.ModParser.C2_RATE : 0,
      loop_end: looped ? (s.repeatStart + s.repeatLen) / window.ModParser.C2_RATE : 0,
      config: { adsr: { a: 0.005, d: 0, s: 1, r: 0.05 }, gain: 1, ...(detune ? { detune } : {}) }, enabled: 1,
    });
    if (sr?.error || !sr?.id) { sampleFails++; continue; }
    const ir = await API('/audio/instruments', 'POST', {
      name: `${base}_i${String(idx).padStart(2, '0')}`, category: 'misc',
      waveform: 'sine', sample_id: sr.id, config: {}, enabled: 1,
    });
    if (ir?.error || !ir?.id) { sampleFails++; continue; }
    instByModIdx[idx] = ir.id;
  }

  // 2. Remap placeholder refs → real ids. Note cells whose sample failed are dropped;
  //    effect-only cells (note null) are kept — they only modulate a live voice, so
  //    they carry no instrument of their own.
  const instrumentIds = new Set();
  for (const ch of mod.channels) {
    for (let i = 0; i < ch.length; i++) {
      const st = ch[i];
      if (!st) continue;
      if (st.note == null) {
        if (typeof st.instrument === 'string' && st.instrument[0] === 'S') st.instrument = instByModIdx[parseInt(st.instrument.slice(1), 10)] || null;
        continue;
      }
      const id = instByModIdx[parseInt(st.instrument.slice(1), 10)];
      if (id) { st.instrument = id; instrumentIds.add(id); }
      else ch[i] = null;
    }
  }

  // 3. Create the song — tempo, loop point and pan come from the parsed module.
  const song = await API('/audio/songs', 'POST', {
    name: base, category: 'misc', tempo: mod.tempo, priority: 5,
    loop_start: mod.loopStart, loop_end: mod.loopEnd,
    instrument_ids: [...instrumentIds], channels: mod.channels,
    channel_pan: mod.channelPan, enabled: 1,
  });
  if (song?.error) { toast(song.error, true); return; }

  const dropped = mod.numChannels > MAX_CHANNELS ? ` · dropped ${mod.numChannels - MAX_CHANNELS} channel(s) over ${MAX_CHANNELS}` : '';
  const skipped = sampleFails ? ` · ${sampleFails} sample(s) skipped` : '';
  toast(`Imported "${base}" — ${mod.channels.length} channels${dropped}${skipped}`, sampleFails > 0);
  closeModal();
  loadPanel('audio');
}

function openModImportModal() {
  const modal = document.getElementById('generic-modal');
  document.getElementById('modal-title').textContent = 'Import ProTracker .MOD';
  document.getElementById('modal-body').innerHTML = `
    <div class="field"><label>Module file <span style="color:var(--text-dim);font-weight:400">(31-sample tagged .MOD — M.K., 6CHN, 8CHN, xxCH)</span></label>
      <input type="file" id="mod-file" accept=".mod,audio/mod">
    </div>
    <div style="margin-top:12px;padding:10px;background:var(--bg3);border-radius:4px;font-size:11px;color:var(--text-dim)">
      Creates one sample + instrument per used module sample, then a song from the pattern data at the
      module's own tempo. Imports volume, arpeggio, portamento, tone portamento, vibrato and volume-slide
      effects, sample finetune, pattern break/jump (loop point), and Amiga stereo panning. Channels past
      ${MAX_CHANNELS} are ignored.
    </div>`;
  const saveBtn = document.getElementById('modal-save');
  saveBtn.textContent = 'Import';
  saveBtn.onclick = async () => {
    const file = document.getElementById('mod-file')?.files[0];
    if (!file) { toast('Choose a .MOD file', true); return; }
    const prev = saveBtn.textContent;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Importing…';
    try {
      await _modImport(await file.arrayBuffer(), file.name);
    } catch (e) {
      toast(`Import failed: ${e.message}`, true);
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = prev;
    }
  };
  modal.style.display = 'flex';
}

// ── CRUD ─────────────────────────────────────────────────────────────────────

function newAudioAsset(tab) {
  if (tab === 'events') { openEventRouteModal(null); return; }
  openAudioModal(tab, {});
}
function editAudioAsset(tab, id) { openAudioModal(tab, findAudioAsset(tab, id) || {}); }
function editEventRoute(id) {
  const row = _audioData.events.find(r => r.id === id);
  openEventRouteModal(row || null);
}

async function deleteAudioAsset(tab, id, name) {
  if (!(await dpConfirm(`Delete "${name}"?`, { danger: true }))) return;
  await API(`/audio/${tab}/${id}`, 'DELETE');
  toast(`"${name}" deleted`);
  loadPanel('audio');
}

async function deleteEventRoute(id) {
  const row = _audioData.events.find(r => r.id === id);
  if (!(await dpConfirm(`Remove this route for "${row?.event_name || id}"?`, { danger: true }))) return;
  await API(`/audio/events/${encodeURIComponent(id)}`, 'DELETE');
  toast('Route removed');
  loadPanel('audio');
}

function _assetOptions(list, current, noneLabel) {
  return `<option value="">${noneLabel}</option>` +
    list.map(r => `<option value="${r.id}" ${r.id === current ? 'selected' : ''}>${r.name}</option>`).join('');
}

async function openEventRouteModal(row) {
  const isNew = !row;
  const modal = document.getElementById('generic-modal');
  document.getElementById('modal-title').textContent = isNew ? 'New Event Route' : `Edit: ${row.event_name}`;
  const zones = await API('/zones').catch(() => []);
  const zoneOpts = Array.isArray(zones)
    ? zones.map(z => `<option value="zone.entered.${z.id}" label="${(z.name || z.id).replace(/"/g, '&quot;')}">`)
    : [];
  document.getElementById('modal-body').innerHTML = `
    <div class="field">
      <label>Event Name <span style="color:var(--text-dim);font-weight:400">(type or choose from list)</span></label>
      <input id="er-event" list="er-events-list" value="${row?.event_name || ''}" placeholder="e.g. weather.rain">
      <datalist id="er-events-list">
        ${KNOWN_EVENTS.map(e => `<option value="${e}"></option>`).join('')}
        ${zoneOpts.map(o => o + '</option>').join('')}
      </datalist>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px">
      <div class="field"><label>SFX (one-shot)</label>
        <select id="er-sfx">${_assetOptions(_audioData.sfx, row?.sfx_id, '— none —')}</select></div>
      <div class="field"><label>Sample (SNES one-shot)</label>
        <select id="er-sample">${_assetOptions(_audioData.samples, row?.sample_id, '— none —')}</select></div>
      <div class="field"><label>Ambient (loop)</label>
        <select id="er-ambient">${_assetOptions(_audioData.ambient, row?.ambient_id, '— none —')}</select></div>
      <div class="field"><label>Song (music)</label>
        <select id="er-song">${_assetOptions(_audioData.songs, row?.song_id, '— none —')}</select></div>
    </div>
    <div style="display:flex;align-items:center;gap:24px;margin-top:12px">
      <div class="field" style="margin:0"><label>Scope</label>
        <select id="er-scope">
          <option value="zone" ${(row?.scope || 'zone') === 'zone' ? 'selected' : ''}>zone — everyone in the zone hears it</option>
          <option value="player" ${row?.scope === 'player' ? 'selected' : ''}>player — only the triggering player hears it</option>
        </select></div>
      <span><input type="checkbox" id="er-enabled" ${row?.enabled !== 0 ? 'checked' : ''}>
        <label for="er-enabled" style="margin:0;cursor:pointer">Enabled</label></span>
    </div>
    <div style="margin-top:14px;padding:10px;background:var(--bg3);border-radius:4px;font-size:11px;color:var(--text-dim)">
      <strong>How this works:</strong> when the server emits the event, the plugin checks this table first.
      If a route is configured it plays those assets; otherwise the plugin falls back to its hardcoded defaults
      (e.g. <code>enemy.attacked</code> defaults to the <em>combat_hit</em> SFX). You can override any default
      or add routes for new events like <code>weather.rain</code> that have no built-in audio yet.
    </div>`;
  const saveBtn = document.getElementById('modal-save');
  saveBtn.textContent = 'Save';
  saveBtn.onclick = async () => {
    const eventName = document.getElementById('er-event').value.trim();
    if (!eventName) { toast('Event name is required', true); return; }
    const body = {
      event_name: eventName,
      sfx_id: document.getElementById('er-sfx').value || null,
      sample_id: document.getElementById('er-sample').value || null,
      ambient_id: document.getElementById('er-ambient').value || null,
      song_id: document.getElementById('er-song').value || null,
      scope: document.getElementById('er-scope').value,
      enabled: document.getElementById('er-enabled').checked ? 1 : 0,
    };
    const r = isNew
      ? await API('/audio/events', 'POST', body)
      : await API(`/audio/events/${encodeURIComponent(row.id)}`, 'PUT', body);
    if (r?.error) { toast(r.error, true); return; }
    toast(isNew ? 'Route created' : 'Route updated');
    closeModal(); loadPanel('audio');
  };
  modal.style.display = 'flex';
}

// ── Step Sequencer ────────────────────────────────────────────────────────────

let _sqCh = [];
let _sqBars = 4;
let _sqView = 'grid';
let _sqPop = null;
let _sqPlaying = false;
let _sqPan = null;   // channel_pan of the song being edited (MOD stereo), for faithful preview
let _sqSwing = 0.5;  // the song's swing, so the preview grooves as the game will

const _SQ_NOTES = ['C','C#','D','Eb','E','F','F#','G','Ab','A','Bb','B'];

function _sqNoteOpts(cur) {
  return [2,3,4,5,6].flatMap(o =>
    _SQ_NOTES.map(n => { const v=n+o; return `<option value="${v}"${v===cur?' selected':''}>${v}</option>`; })
  ).join('');
}

function _sqInstOpts(cur) {
  return `<option value="">(none)</option>` +
    _audioData.instruments.map(i =>
      `<option value="${i.id}"${i.id===cur?' selected':''}>${i.name}</option>`
    ).join('');
}

function _sqInjectCss() {
  if (document.getElementById('sq-css')) return;
  const s = document.createElement('style');
  s.id = 'sq-css';
  s.textContent = `
.sq-vtab{padding:4px 12px;border:1px solid var(--border);background:var(--bg2);color:var(--text-dim);border-radius:3px;cursor:pointer;font-size:11px}
.sq-vtab.sq-vtab-on{background:var(--accent);color:#000;border-color:var(--accent)}
.sq-lrow{height:36px;border-bottom:1px solid var(--border);display:flex;align-items:center;padding:0 6px;gap:4px;background:var(--bg2);box-sizing:border-box;transition:background 0.05s,border-left 0.05s}
.sq-lrow-hdr{height:24px;border-bottom:1px solid var(--border);background:var(--bg2)}
.sq-lrow.sq-ch-active{background:rgba(0,240,255,0.10)!important;border-left:3px solid var(--accent)}
.sq-rrow{height:36px;border-bottom:1px solid var(--border);display:flex;align-items:stretch;box-sizing:border-box}
.sq-rrow-hdr{height:24px;border-bottom:1px solid var(--border);display:flex}
.sq-cell{width:18px;min-width:18px;border-right:1px solid #1c1c1c;display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:6px;color:transparent;user-select:none;flex-shrink:0}
.sq-cell:hover{background:rgba(255,180,0,0.15)!important}
.sq-cell.sq-bs{border-left:2px solid #383838}
.sq-cell.sq-b4{border-left:1px solid #2a2a2a}
.sq-cell.sq-f{background:rgba(255,140,0,0.28);color:#ffa040}
.sq-cell.sq-f:hover{background:rgba(255,140,0,0.48)!important}
.sq-hcell{width:18px;min-width:18px;height:100%;border-right:1px solid #1c1c1c;display:flex;align-items:center;justify-content:center;font-size:7px;color:var(--text-dim);flex-shrink:0}
.sq-hcell.sq-bs{border-left:2px solid #383838;color:var(--accent);font-size:8px}
.sq-inst{font-size:9px;max-width:105px;flex:1;background:var(--bg);border:1px solid var(--border);color:var(--text);border-radius:2px;padding:1px 2px}
.sq-note{font-size:9px;width:44px;background:var(--bg);border:1px solid var(--border);color:var(--accent);border-radius:2px;padding:1px 2px}
.sq-del{padding:1px 5px;font-size:10px;background:none;border:1px solid #443;color:#a66;border-radius:2px;cursor:pointer;flex-shrink:0}
.sq-del:hover{background:#332;color:#f99}
.sq-pop{position:fixed;z-index:9999;background:var(--bg2);border:1px solid var(--accent);border-radius:5px;padding:10px 12px;display:flex;flex-direction:column;gap:8px;min-width:180px;font-size:11px;box-shadow:0 4px 20px rgba(0,0,0,.7)}
.sq-pop label{font-size:9px;letter-spacing:1px;color:var(--text-dim);display:block}
.sq-pop select,.sq-pop input[type=range]{width:100%;background:var(--bg);border:1px solid var(--border);color:var(--text);padding:2px 4px;border-radius:3px;font-size:11px}
.sq-pop-row{display:flex;gap:6px}
.sq-pop-del{flex:1;background:#221;border:1px solid #443;color:#f77;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:10px}
.sq-pop-ok{flex:1;background:var(--accent);border:1px solid var(--accent);color:#000;border-radius:3px;padding:4px 8px;cursor:pointer;font-size:10px}
#sq-playhead{position:absolute;top:24px;bottom:0;width:18px;background:rgba(255,180,0,0.12);border-left:2px solid rgba(255,180,0,0.75);pointer-events:none;z-index:3;display:none}`;
  document.head.appendChild(s);
}

function _sqInit(row) {
  _sqView = 'grid';
  _sqBars = 4;
  _sqCh = [];
  _sqPan = Array.isArray(row.channel_pan) && row.channel_pan.length ? row.channel_pan : null;
  _sqSwing = row.swing ?? 0.5;
  if (row.channels?.length) {
    _sqCh = row.channels.slice(0, MAX_CHANNELS).map(ch => [...(ch || [])]);
    _sqBars = Math.max(1, Math.ceil((_sqCh[0]?.length || 0) / 16));
  }
  const total = _sqBars * 16;
  _sqCh = _sqCh.map(ch => {
    const a = new Array(total).fill(null);
    for (let i = 0; i < Math.min(ch.length, total); i++) a[i] = ch[i] ?? null;
    return a;
  });
}

function _sqDomVal(ch, key) {
  const counts = {};
  ch.forEach(s => { if (s?.[key]) counts[s[key]] = (counts[s[key]] || 0) + 1; });
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

function _sqGetInstrumentIds() {
  const ids = new Set();
  document.querySelectorAll('.sq-inst').forEach(el => { if (el.value) ids.add(el.value); });
  _sqCh.forEach(ch => ch.forEach(s => { if (s?.instrument) ids.add(s.instrument); }));
  return [...ids];
}

function _sqUpdateStats() {
  const el = document.getElementById('sq-stats');
  if (!el) return;
  const tempo = parseInt(document.getElementById('sg-tempo')?.value) || 120;
  const steps = _sqBars * 16;
  const secs = Math.round(steps / (tempo * 4) * 10) / 10;
  el.textContent = `${_sqBars} bars · ${steps} steps · ~${secs}s`;
}

function _sqRender() {
  const grid = document.getElementById('sq-grid');
  if (!grid) return;
  const n = _sqBars * 16;

  // Left panel: fixed channel headers
  let leftHtml = `<div class="sq-lrow-hdr"></div>`;
  _sqCh.forEach((ch, ci) => {
    const domInst = _sqDomVal(ch, 'instrument') || '';
    const domNote = _sqDomVal(ch, 'note') || 'C4';
    leftHtml += `<div class="sq-lrow">
      <select class="sq-inst" data-ci="${ci}">${_sqInstOpts(domInst)}</select>
      <select class="sq-note" data-ci="${ci}">${_sqNoteOpts(domNote)}</select>
      <button class="sq-del" data-ci="${ci}">✕</button>
    </div>`;
  });

  // Right panel: bar labels + step rows
  let barLabelHtml = '';
  for (let s = 0; s < n; s++) {
    const isBar = s % 16 === 0;
    const lbl = isBar ? 'B' + (Math.floor(s / 16) + 1) : (s % 4 === 0 ? '·' : '');
    barLabelHtml += `<div class="sq-hcell${isBar ? ' sq-bs' : ''}">${lbl}</div>`;
  }

  let chRowsHtml = '';
  _sqCh.forEach((ch, ci) => {
    let cells = '';
    for (let s = 0; s < n; s++) {
      const st = ch[s];
      const bs = s % 16 === 0 ? ' sq-bs' : (s % 4 === 0 ? ' sq-b4' : '');
      cells += `<div class="sq-cell${bs}${st ? ' sq-f' : ''}" data-ci="${ci}" data-si="${s}">${st && st.note ? st.note : ''}</div>`;
    }
    chRowsHtml += `<div class="sq-rrow">${cells}</div>`;
  });

  grid.innerHTML = `
    <div id="sq-left" style="flex-shrink:0;width:190px;overflow:hidden;border-right:2px solid var(--border)">
      ${leftHtml}
    </div>
    <div id="sq-right" style="flex:1;overflow:auto;position:relative">
      <div id="sq-playhead"></div>
      <div class="sq-rrow-hdr">${barLabelHtml}</div>
      ${chRowsHtml}
    </div>`;

  const sqLeft = document.getElementById('sq-left');
  const sqRight = document.getElementById('sq-right');
  sqRight.addEventListener('scroll', () => { sqLeft.scrollTop = sqRight.scrollTop; });

  sqRight.querySelectorAll('.sq-cell').forEach(cell => {
    cell.addEventListener('click', () => {
      const ci = +cell.dataset.ci, si = +cell.dataset.si;
      if (_sqCh[ci][si]) {
        _sqOpenPop(cell, ci, si);
      } else {
        const inst = sqLeft.querySelector(`.sq-inst[data-ci="${ci}"]`)?.value || '';
        const note = sqLeft.querySelector(`.sq-note[data-ci="${ci}"]`)?.value || 'C4';
        _sqCh[ci][si] = { note, instrument: inst, vol: 0.6 };
        cell.classList.add('sq-f');
        cell.textContent = note;
      }
    });
  });

  sqLeft.querySelectorAll('.sq-del').forEach(btn => {
    btn.addEventListener('click', () => {
      _sqCh.splice(+btn.dataset.ci, 1);
      _sqRender();
    });
  });

  sqLeft.querySelectorAll('.sq-inst').forEach(sel => {
    sel.addEventListener('change', () => {
      const ci = +sel.dataset.ci;
      const newInst = sel.value;
      _sqCh[ci].forEach(st => { if (st) st.instrument = newInst; });
    });
  });
}

function _sqClosePop() {
  if (_sqPop) { _sqPop.remove(); _sqPop = null; }
}

function _sqOpenPop(cell, ci, si) {
  _sqClosePop();
  const st = _sqCh[ci][si];
  const vol = st?.vol ?? 0.6;
  const pop = document.createElement('div');
  pop.className = 'sq-pop';
  pop.innerHTML = `
    <div style="font-size:9px;color:var(--accent);letter-spacing:1px">CH${ci + 1} · STEP${si + 1}</div>
    <div><label>NOTE</label><select id="sq-pnote">${_sqNoteOpts(st?.note || 'C4')}</select></div>
    <div><label>VOL <span id="sq-pvl">${Math.round(vol * 100)}%</span></label>
      <input type="range" id="sq-pvol" min="0" max="1" step="0.05" value="${vol}"></div>
    <div class="sq-pop-row">
      <button class="sq-pop-del" id="sq-pdel">✕ Clear</button>
      <button class="sq-pop-ok" id="sq-pok">OK</button>
    </div>`;

  const r = cell.getBoundingClientRect();
  pop.style.top  = Math.min(r.bottom + 4, window.innerHeight - 190) + 'px';
  pop.style.left = Math.max(4, Math.min(r.left, window.innerWidth - 200)) + 'px';
  document.body.appendChild(pop);
  _sqPop = pop;

  pop.querySelector('#sq-pvol').oninput = function() {
    pop.querySelector('#sq-pvl').textContent = Math.round(this.value * 100) + '%';
  };
  pop.querySelector('#sq-pdel').onclick = () => {
    _sqCh[ci][si] = null;
    cell.classList.remove('sq-f');
    cell.textContent = '';
    _sqClosePop();
  };
  pop.querySelector('#sq-pok').onclick = () => {
    const note = pop.querySelector('#sq-pnote').value;
    const v    = parseFloat(pop.querySelector('#sq-pvol').value);
    const inst = document.querySelector(`.sq-inst[data-ci="${ci}"]`)?.value || st?.instrument || '';
    _sqCh[ci][si] = { note, instrument: inst, vol: v };
    cell.classList.add('sq-f');
    cell.textContent = note;
    _sqClosePop();
  };

  setTimeout(() => {
    document.addEventListener('mousedown', function h(e) {
      if (!pop.contains(e.target)) { _sqClosePop(); document.removeEventListener('mousedown', h); }
    });
  }, 50);
}

function _sqClearPlayhead() {
  const ph = document.getElementById('sq-playhead');
  if (ph) ph.style.display = 'none';
  document.querySelectorAll('.sq-lrow').forEach(r => r.classList.remove('sq-ch-active'));
}

function _sqOnStep(stepIdx, active) {
  const ph = document.getElementById('sq-playhead');
  if (!ph) return;
  ph.style.display = '';
  ph.style.left = (stepIdx * 18) + 'px';
  const right = document.getElementById('sq-right');
  if (right) {
    const phLeft = stepIdx * 18;
    if (phLeft < right.scrollLeft || phLeft + 18 > right.scrollLeft + right.clientWidth) {
      right.scrollLeft = Math.max(0, phLeft - right.clientWidth * 0.3);
    }
  }
  document.querySelectorAll('.sq-lrow').forEach((row, ci) => {
    row.classList.toggle('sq-ch-active', !!(active[ci]));
  });
}

function _sqTogglePlay() {
  if (_sqPlaying) {
    window.AudioEngine?.stopMusic();
    _sqPlaying = false;
    _sqClearPlayhead();
  } else {
    window.AudioEngine?.init();
    const tempo = parseInt(document.getElementById('sg-tempo')?.value) || 120;
    const instrumentIds = _sqGetInstrumentIds();
    const _instrumentsById = _resolveInstrumentsById(instrumentIds);
    window.AudioEngine.playMusic({ name: '_preview', tempo, channels: _sqCh, instrument_ids: instrumentIds, _instrumentsById, priority: 5, onStep: _sqOnStep, channel_pan: _sqPan || [], swing: _sqSwing });
    _sqPlaying = true;
  }
  const btn = document.getElementById('sq-play');
  if (btn) { btn.textContent = _sqPlaying ? '⏹ Stop' : '▶ Play'; btn.classList.toggle('danger', _sqPlaying); }
}

// ── End Step Sequencer ────────────────────────────────────────────────────────

// Inline "?" help affordance — a subtle superscript circle carrying a native
// title tooltip. Reused across the sound editors to explain non-obvious fields
// without spending a whole help line per control (see styles.css .audio-help).
function _help(text) {
  return `<span class="audio-help" title="${text.replace(/"/g, '&quot;')}">?</span>`;
}

// ── Live visualization (approach b: static ADSR + filter response) ───────────
// The AudioEngine does NOT expose its AudioContext / master bus on its public
// surface (window.AudioEngine only has playSfx/playMusic/loopSound/…), and the
// task forbids editing the engine — so an AnalyserNode tap of the live signal
// (approach a) isn't possible read-only. Instead we draw a deterministic
// approximation from the current form values: the ADSR amplitude envelope and
// the filter's frequency-response curve. This still lets the user SEE how
// attack/decay/sustain/release and filter type/freq/Q reshape the sound, and it
// redraws on every field edit. Purely a canvas paint — no audio is produced.
function _drawAudioViz(canvasId, adsr, filter) {
  const cv = document.getElementById(canvasId);
  if (!cv) return;
  // Match the backing store to the displayed pixel size for crisp lines.
  const w = cv.clientWidth || 300, h = cv.clientHeight || 70;
  cv.width = w; cv.height = h;
  const g = cv.getContext('2d');
  g.clearRect(0, 0, w, h);

  // Left ~62%: ADSR envelope (amplitude over a fixed 1.0s note-on + release).
  const envW = Math.round(w * 0.62), pad = 6;
  const a = Math.max(0, adsr.a || 0), d = Math.max(0, adsr.d || 0);
  const s = Math.min(1, Math.max(0, adsr.s ?? 0.7)), r = Math.max(0, adsr.r || 0);
  const hold = 1.0; // seconds of sustain shown before release
  const total = a + d + hold + r || 1;
  const gx = ci => pad + (ci / total) * (envW - pad * 2);
  const gy = amp => (h - pad) - amp * (h - pad * 2);
  g.strokeStyle = '#39ff8f'; g.lineWidth = 1.5; g.beginPath();
  g.moveTo(gx(0), gy(0));
  g.lineTo(gx(a), gy(1));               // attack → peak
  g.lineTo(gx(a + d), gy(s));           // decay → sustain level
  g.lineTo(gx(a + d + hold), gy(s));    // sustain hold
  g.lineTo(gx(total), gy(0));           // release → 0
  g.stroke();
  g.fillStyle = '#7878a0'; g.font = '8px monospace';
  g.fillText('ADSR', pad, pad + 7);

  // Right ~38%: filter magnitude response sketch across 20Hz–20kHz (log x).
  const fx0 = envW + 4, fw = w - fx0 - pad;
  g.strokeStyle = '#333'; g.beginPath(); g.moveTo(fx0 - 2, pad); g.lineTo(fx0 - 2, h - pad); g.stroke();
  const type = filter.type || 'lowpass';
  const fc = Math.max(20, filter.freq || 4000), q = Math.max(0.1, filter.q || 1);
  const lg = f => Math.log10(f);
  const nx = f => fx0 + ((lg(f) - lg(20)) / (lg(20000) - lg(20))) * fw;
  // Approximate biquad magnitude (dB) → 0..1 for drawing. Peak near fc scales with Q.
  const mag = f => {
    const ratio = f / fc, peak = Math.min(1, 0.35 + q * 0.12);
    let m;
    if (type === 'lowpass') m = 1 / Math.sqrt(1 + Math.pow(ratio, 4));
    else if (type === 'highpass') m = 1 / Math.sqrt(1 + Math.pow(1 / ratio, 4));
    else if (type === 'notch') m = Math.abs(ratio - 1) < 0.15 / q ? 0.05 : 1;
    else /* bandpass */ m = 1 / Math.sqrt(1 + Math.pow((ratio - 1 / ratio) * (2 * q), 2));
    if ((type === 'lowpass' || type === 'highpass') && Math.abs(f - fc) / fc < 0.25) m = Math.max(m, peak);
    return Math.min(1, m);
  };
  g.strokeStyle = '#ff9a3c'; g.lineWidth = 1.5; g.beginPath();
  for (let px = 0; px <= fw; px += 2) {
    const f = Math.pow(10, lg(20) + (px / fw) * (lg(20000) - lg(20)));
    const y = (h - pad) - mag(f) * (h - pad * 2);
    if (px === 0) g.moveTo(fx0 + px, y); else g.lineTo(fx0 + px, y);
  }
  g.stroke();
  // Cutoff marker + label.
  g.strokeStyle = '#ff2ec4'; g.setLineDash([2, 2]); g.beginPath();
  g.moveTo(nx(fc), pad); g.lineTo(nx(fc), h - pad); g.stroke(); g.setLineDash([]);
  g.fillStyle = '#7878a0';
  g.fillText(`${type} ${fc >= 1000 ? (fc / 1000).toFixed(1) + 'k' : Math.round(fc)}Hz Q${q}`, fx0, pad + 7);
}

// Read the ADSR + filter fields for a given prefix and repaint that editor's
// viz canvas (`<prefix>-viz`). Wired to the config inputs' `input` events.
function _refreshAudioViz(prefix) {
  const num = (id, fb) => { const el = document.getElementById(id); if (!el) return fb; const v = parseFloat(el.value); return isNaN(v) ? fb : v; };
  const adsr = { a: num(`${prefix}-a`, 0.01), d: num(`${prefix}-d`, 0.05), s: num(`${prefix}-s`, 0.7), r: num(`${prefix}-r`, 0.15) };
  const filter = { type: document.getElementById(`${prefix}-filtertype`)?.value || 'lowpass', freq: num(`${prefix}-filterfreq`, 4000), q: num(`${prefix}-filterq`, 1) };
  _drawAudioViz(`${prefix}-viz`, adsr, filter);
}

// Attach input listeners so the viz redraws as ADSR/filter fields change, then
// paint once immediately. Call after the editor HTML (incl. the canvas) is in DOM.
function _wireAudioViz(prefix) {
  ['-a', '-d', '-s', '-r', '-filtertype', '-filterfreq', '-filterq'].forEach(suffix => {
    const el = document.getElementById(prefix + suffix);
    if (el) el.addEventListener('input', () => _refreshAudioViz(prefix));
  });
  _refreshAudioViz(prefix);
}

const FILTER_TYPES = ['lowpass', 'highpass', 'bandpass', 'notch', 'peaking', 'lowshelf', 'highshelf', 'allpass'];
const NOISE_COLOURS = ['white', 'pink', 'brown'];

// The config each form was opened with, by prefix. The readers start from it and
// overwrite only what the form shows, so a key the form has no field for (an
// ambient's sparkles, a layer's noiseSeed, a send) survives an edit instead of
// being dropped on save.
const _ilPrev = {};

function _formantsText(f) {
  if (!Array.isArray(f) || !f.length) return '';
  if (f.every(b => typeof b === 'number')) return f.join(', ');
  return JSON.stringify(f).replace(/"/g, '&quot;');
}
function _parseFormants(text) {
  const t = (text || '').trim();
  if (!t) return null;
  if (t.startsWith('[')) {
    try { const a = JSON.parse(t); return Array.isArray(a) && a.length ? a : null; } catch { return null; }
  }
  const nums = t.split(/[\s,]+/).map(Number).filter(n => n > 0);
  return nums.length ? nums : null;
}

function instrumentLikeConfigFields(cfg, prefix) {
  cfg = cfg || {};
  _ilPrev[prefix] = cfg;
  const adsr = cfg.adsr || {};
  const filter = cfg.filter || {};
  const vibrato = cfg.vibrato || {};
  const tremolo = cfg.tremolo || {};
  const fm = cfg.fm || {};
  const op2 = fm.op2 || {};
  const echo = cfg.echo || {};
  return `
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px">
      <div class="field"><label>Attack${_help('Seconds to ramp from silence up to full volume when the note starts.')}</label><input id="${prefix}-a" type="number" step="0.01" min="0" value="${adsr.a ?? 0.01}"></div>
      <div class="field"><label>Decay${_help('Seconds to fall from the peak down to the sustain level.')}</label><input id="${prefix}-d" type="number" step="0.01" min="0" value="${adsr.d ?? 0.05}"></div>
      <div class="field"><label>Sustain${_help('Held volume level (0–1) after decay, while the note is on.')}</label><input id="${prefix}-s" type="number" step="0.05" min="0" max="1" value="${adsr.s ?? 0.7}"></div>
      <div class="field"><label>Release${_help('Seconds to fade to silence after the note ends.')}</label><input id="${prefix}-r" type="number" step="0.01" min="0" value="${adsr.r ?? 0.15}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Filter Type${_help('lowpass cuts highs, highpass cuts lows, bandpass keeps a band, notch removes a band. peaking boosts or cuts a band by Filter Gain; lowshelf and highshelf boost or cut everything below or above the frequency.')}</label><select id="${prefix}-filtertype">
        ${FILTER_TYPES.map(t => `<option value="${t}" ${(filter.type || 'lowpass') === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select></div>
      <div class="field"><label>Filter Freq (Hz)${_help('Cutoff / center frequency the filter pivots around.')}</label><input id="${prefix}-filterfreq" type="number" min="20" value="${filter.freq ?? 4000}"></div>
      <div class="field"><label>Filter Q${_help('Resonance: higher Q makes a sharper, more peaked response at the cutoff.')}</label><input id="${prefix}-filterq" type="number" step="0.1" min="0" value="${filter.q ?? 1}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Filter Gain (dB)${_help('Boost (positive) or cut (negative) for peaking, lowshelf and highshelf. The other types ignore it. Blank for none.')}</label><input id="${prefix}-filtergain" type="number" step="0.5" value="${filter.gain ?? ''}"></div>
      <div class="field"><label>Filter Sweep To (Hz)${_help('Cutoff travels here over Sweep Time — the same idea as Pitch Bend, but on the filter. Leave 0 for a static filter. Opening a lowpass across the note is what reads as a bloom or a charge-up.')}</label><input id="${prefix}-filterto" type="number" min="0" value="${filter.to ?? 0}"></div>
      <div class="field"><label>Filter Sweep Time (s)${_help('Seconds for the cutoff to reach (most of the way to) the sweep target.')}</label><input id="${prefix}-filtertime" type="number" step="0.05" min="0" value="${filter.time ?? 0}"></div>
    </div>
    <canvas id="${prefix}-viz" class="audio-viz" title="Left: ADSR amplitude envelope. Right: filter frequency response."></canvas>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Vibrato Rate${_help('Pitch-wobble speed in Hz. 0 = off.')}</label><input id="${prefix}-vibrate" type="number" step="0.5" min="0" value="${vibrato.rate ?? 0}"></div>
      <div class="field"><label>Vibrato Depth (¢)${_help('Pitch-wobble amount in cents (100¢ = one semitone).')}</label><input id="${prefix}-vibdepth" type="number" step="1" min="0" value="${vibrato.depth ?? 0}"></div>
      <div class="field"><label>Tremolo Rate${_help('Volume-wobble speed in Hz. 0 = off.')}</label><input id="${prefix}-tremrate" type="number" step="0.5" min="0" value="${tremolo.rate ?? 0}"></div>
      <div class="field"><label>Tremolo Depth${_help('Volume-wobble amount (0–1) applied at the tremolo rate.')}</label><input id="${prefix}-tremdepth" type="number" step="0.05" min="0" max="1" value="${tremolo.depth ?? 0}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>FM Ratio (× note)${_help('Modulator frequency as a MULTIPLE of the note — 1 = harmonic, 3.5 = bell, 14 = Rhodes. Use this for anything played at more than one pitch: it keeps the timbre the same across the keyboard. Overrides FM Rate. 0 = off.')}</label><input id="${prefix}-fmratio" type="number" step="0.01" min="0" value="${fm.ratio ?? 0}"></div>
      <div class="field"><label>FM Rate (Hz)${_help('Modulator frequency in absolute Hz — right for a fixed-pitch impact, wrong for an instrument. Ignored when FM Ratio is set. 0 = off.')}</label><input id="${prefix}-fmrate" type="number" step="1" min="0" value="${fm.rate ?? 0}"></div>
      <div class="field"><label>FM Depth (Hz)${_help('Frequency deviation in Hz. Ignored when FM Index is set.')}</label><input id="${prefix}-fmdepth" type="number" step="1" min="0" value="${fm.depth ?? 0}"></div>
      <div class="field"><label>FM Wave${_help("The modulator's own waveform. Sine is classic FM; square and sawtooth are far grittier sideband families.")}</label><select id="${prefix}-fmwave">
        ${['sine', 'square', 'sawtooth', 'triangle'].map(t => `<option value="${t}" ${(fm.wave || 'sine') === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select></div>
      <div class="field"><label>FM Brightness (velocity)${_help('How far a note’s velocity opens the index. This is what makes playing HARDER change the timbre rather than only the volume — the difference between a piano and a keyboard. 0 = velocity only moves the level. Try 1.5.')}</label><input id="${prefix}-fmbright" type="number" step="0.1" min="0" value="${fm.bright ?? 0}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>FM Index${_help('Modulation index — deviation ÷ modulator freq. Scale-free, so it survives a change of pitch where Depth does not. Overrides FM Depth. 0 = use Depth.')}</label><input id="${prefix}-fmindex" type="number" step="0.05" min="0" value="${fm.index ?? 0}"></div>
      <div class="field"><label>FM Index End${_help('Where the index travels to over Sweep Time. An index COLLAPSING from high to low is what turns a tone into a STRUCK object — the single most expressive control here. Leave blank for a static index.')}</label><input id="${prefix}-fmindexend" type="number" step="0.05" min="0" value="${fm.indexEnd ?? ''}"></div>
      <div class="field"><label>FM Depth Sweep To (Hz)${_help('The same sweep expressed in raw Hz, for a layer authored with Depth rather than Index. Ignored when Index End is set. Leave blank for a static index.')}</label><input id="${prefix}-fmdepthto" type="number" step="1" min="0" value="${fm.depthTo ?? ''}"></div>
      <div class="field"><label>FM Rate Sweep To (Hz)${_help('Modulator pitch travels here over Sweep Time. Falling modulator pitch is what makes an impact read as inharmonic rather than musical. 0 = static. Ignored when FM Ratio drives a pitch bend.')}</label><input id="${prefix}-fmrateto" type="number" step="1" min="0" value="${fm.rateTo ?? 0}"></div>
      <div class="field"><label>FM Sweep Time (s)${_help('Seconds for the index and modulator pitch to reach (most of the way to) their targets.')}</label><input id="${prefix}-fmtime" type="number" step="0.01" min="0" value="${fm.time ?? 0}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>FM Ratio Sweep To (× note)${_help('The modulator-pitch sweep expressed as a multiple of the note rather than in Hz, so it tracks pitch the way FM Ratio does. Overrides Rate Sweep To. 0 = off.')}</label><input id="${prefix}-fmratioto" type="number" step="0.01" min="0" value="${fm.ratioTo ?? 0}"></div>
      <div class="field"><label>Op2 Ratio (× note)${_help('SECOND OPERATOR, in series: it modulates the modulator, not the carrier. This is where FM stops sounding like oscillators and starts sounding like a material. Ratio is against the NOTE, same as FM Ratio. 0 = no second operator.')}</label><input id="${prefix}-op2ratio" type="number" step="0.01" min="0" value="${op2.ratio ?? 0}"></div>
      <div class="field"><label>Op2 Index${_help("Second operator's modulation index. Small numbers go a long way — this compounds through the first operator.")}</label><input id="${prefix}-op2index" type="number" step="0.05" min="0" value="${op2.index ?? 0}"></div>
      <div class="field"><label>Op2 Index End${_help("Where the second operator's index travels to, over FM Sweep Time. Blank for static.")}</label><input id="${prefix}-op2indexend" type="number" step="0.05" min="0" value="${op2.indexEnd ?? ''}"></div>
      <div class="field"><label>Echo Mix${_help('Wet/dry blend of the echo (0 = dry, 1 = full echo).')}</label><input id="${prefix}-echomix" type="number" step="0.01" min="0" max="1" value="${echo.mix ?? 0}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Op2 Wave${_help("The second operator's own waveform. Sine is the default.")}</label><select id="${prefix}-op2wave">
        ${['sine', 'square', 'sawtooth', 'triangle'].map(t => `<option value="${t}" ${(op2.wave || 'sine') === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select></div>
      <div class="field"><label>Op2 Ratio Sweep To (× note)${_help("Where the second operator's pitch travels, as a multiple of the note. 0 = static.")}</label><input id="${prefix}-op2ratioto" type="number" step="0.01" min="0" value="${op2.ratioTo ?? 0}"></div>
      <div class="field"><label>Op2 Sweep Time (s)${_help("Seconds for the second operator's sweeps. Blank uses FM Sweep Time.")}</label><input id="${prefix}-op2time" type="number" step="0.01" min="0" value="${op2.time ?? ''}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Pitch Bend To (Hz)${_help('The pitch travels here over Bend Time. 0 = no bend. A ratio FM modulator follows it.')}</label><input id="${prefix}-bendto" type="number" step="1" min="0" value="${cfg.pitchBend?.to ?? 0}"></div>
      <div class="field"><label>Bend Time (s)${_help('Seconds for the pitch to get most of the way to Bend To.')}</label><input id="${prefix}-bendtime" type="number" step="0.01" min="0" value="${cfg.pitchBend?.time ?? 0.2}"></div>
      <div class="field"><label>Detune (¢)${_help('A fixed pitch offset in cents (100 = one semitone).')}</label><input id="${prefix}-detune" type="number" step="1" value="${cfg.detune ?? 0}"></div>
    </div>
    <div class="field" style="margin-top:10px"><label>Formants${_help('A bank of parallel resonators in place of the filter, the way a throat shapes a vowel. Comma-separated Hz (700, 1220, 2600 is roughly ah), or a JSON list of {freq, q, gain}. Blank for none.')}</label><input id="${prefix}-formants" value="${_formantsText(cfg.formants)}" placeholder="e.g. 700, 1220, 2600"></div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Noise Colour${_help('The noise this layer mixes in. White is bright and even; pink is softer (rain, crowds, air); brown is darkest (rumble, surf, wind).')}</label><select id="${prefix}-noisecolour">
        ${NOISE_COLOURS.map(t => `<option value="${t}" ${(cfg.noise || 'white') === t ? 'selected' : ''}>${t}</option>`).join('')}
      </select></div>
      <div class="field"><label>Stereo Width (0-1)${_help("Spreads the layer's noise across the two ears. 0 is mono, as before; 1 is fully wide.")}</label><input id="${prefix}-width" type="number" step="0.05" min="0" max="1" value="${cfg.width ?? 0}"></div>
      <div class="field"><label>Pan (-1 to 1)${_help('Where this layer sits: -1 hard left, 1 hard right, 0 centre.')}</label><input id="${prefix}-pan" type="number" step="0.05" min="-1" max="1" value="${cfg.pan ?? 0}"></div>
    </div>
    <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:10px;margin-top:10px">
      <div class="field"><label>Echo Delay (s)${_help('Time between echo repeats, in seconds.')}</label><input id="${prefix}-echodelay" type="number" step="0.01" min="0" value="${echo.delay ?? 0.18}"></div>
      <div class="field"><label>Echo Feedback${_help('How much of each echo feeds back into the next (higher = more repeats).')}</label><input id="${prefix}-echofb" type="number" step="0.05" min="0" max="0.95" value="${echo.feedback ?? 0.35}"></div>
      <div class="field"><label>Drive (0-1)${_help('Soft-clip distortion. Sits after the envelope and before the filter, so it behaves like an amplifier: a hard attack comes out dirtier than the tail. Normalised, so raising it adds harmonics without adding level. 0 = clean.')}</label><input id="${prefix}-drive" type="number" step="0.05" min="0" max="1" value="${cfg.drive ?? 0}"></div>
      <div class="field"><label>Noise Mix (0-1)${_help('Blends in white noise alongside the waveform — good for percussion and texture.')}</label><input id="${prefix}-noisemix" type="number" step="0.05" min="0" max="1" value="${cfg.noiseMix ?? 0}"></div>
      <div class="field"><label>Gain (0-1)${_help('Overall output level of this sound.')}</label><input id="${prefix}-gain" type="number" step="0.05" min="0" max="1" value="${cfg.gain ?? 1}"></div>
    </div>`;
}

// The FM block, read once. Both editors below render it from the SAME
// instrumentLikeConfigFields, so reading it in two places is two chances for the
// instrument form and the SFX-layer form to disagree about what a field means —
// which is the drift this repo keeps paying for elsewhere. One reader.
//
// Every key is omitted when it is off, exactly like the filter sweep above: a
// cue authored before ratio/index existed round-trips through this editor byte
// for byte, rather than picking up a drift of `ratio: 0, wave: 'sine'` noise.
function _readFmBlock(prefix, prevFm) {
  const el = (k) => document.getElementById(`${prefix}-${k}`);
  const num = (k, fb = 0) => { const e = el(k); if (!e) return fb; const v = parseFloat(e.value); return isNaN(v) ? fb : v; };
  // Blank ≠ zero for the sweep targets: an index that collapses to 0 is a real
  // and useful voice, so "no sweep" has to be the empty field, not the number.
  const opt = (k) => { const e = el(k); if (!e || e.value.trim() === '') return null; const v = parseFloat(e.value); return isNaN(v) ? null : v; };
  const ratio = num('fmratio'), rate = num('fmrate');
  if (ratio <= 0 && rate <= 0) return null;
  const index = num('fmindex'), indexEnd = opt('fmindexend'), depthTo = opt('fmdepthto');
  const ratioTo = num('fmratioto'), rateTo = num('fmrateto'), time = num('fmtime'), wave = el('fmwave')?.value, bright = num('fmbright');
  const op2 = _readOp2(prefix, prevFm?.op2);
  return {
    ...(ratio > 0 ? { ratio } : { rate }),
    ...(index > 0 ? { index } : { depth: num('fmdepth', 100) }),
    // Both spellings of the sweep are kept, and BOTH have to be readable here.
    // Exposing only the index form silently dropped `depthTo` on save — which is
    // 57 of the 102 hockey layers, every one of them devpanel-editable through
    // HockeySfx.BUILTINS, and the parameter whose loss turns a struck impact into
    // a steady buzz. A form that cannot read a field it can overwrite is a
    // deletion tool.
    ...(indexEnd != null ? { indexEnd } : depthTo != null ? { depthTo } : {}),
    ...(ratioTo > 0 ? { ratioTo } : rateTo > 0 ? { rateTo } : {}),
    ...(time > 0 ? { time } : {}),
    ...(wave && wave !== 'sine' ? { wave } : {}),
    ...(bright > 0 ? { bright } : {}),
    ...(op2 ? { op2 } : {}),
  };
}

// Operator 2, read over the op2 the layer had. It used to be rebuilt from three
// fields, so saving dropped its wave, its sweeps and anything authored in the
// rate/depth spelling. Fields the form shows are written (blank removes them);
// keys it has no field for are kept as they were.
function _readOp2(prefix, prev) {
  const el = (k) => document.getElementById(`${prefix}-${k}`);
  const num = (k) => { const e = el(k); if (!e) return 0; const v = parseFloat(e.value); return isNaN(v) ? 0 : v; };
  const opt = (k) => { const e = el(k); if (!e || e.value.trim() === '') return null; const v = parseFloat(e.value); return isNaN(v) ? null : v; };
  const ratio = num('op2ratio');
  // An op2 authored in absolute Hz shows ratio 0 and is still an operator.
  const byRate = !!(prev && !prev.ratio && prev.rate);
  if (!(ratio > 0) && !byRate) return null;
  const op2 = { ...(prev || {}) };
  if (ratio > 0) { op2.ratio = ratio; delete op2.rate; }
  const index = num('op2index');
  if (ratio > 0 || index > 0) { op2.index = index; if (index > 0) delete op2.depth; }
  const indexEnd = opt('op2indexend');
  if (indexEnd != null) op2.indexEnd = indexEnd; else delete op2.indexEnd;
  const wave = el('op2wave')?.value;
  if (wave && wave !== 'sine') op2.wave = wave; else delete op2.wave;
  const ratioTo = num('op2ratioto');
  if (ratioTo > 0) op2.ratioTo = ratioTo; else delete op2.ratioTo;
  const time = opt('op2time');
  if (time != null) op2.time = time; else delete op2.time;
  return op2;
}

// The layer fields below the FM block: pitch bend, detune, formants, the noise
// colour, width and pan. Written onto `t` (blank or zero removes the key), so the
// instrument, ambient and SFX-layer forms all read them the one way.
function _applyLayerExtras(prefix, t) {
  const el = (k) => document.getElementById(`${prefix}-${k}`);
  if (!el('bendto')) return t;
  const num = (k) => { const e = el(k); if (!e) return 0; const v = parseFloat(e.value); return isNaN(v) ? 0 : v; };
  const opt = (k) => { const e = el(k); if (!e || e.value.trim() === '') return null; const v = parseFloat(e.value); return isNaN(v) ? null : v; };
  const bendTo = num('bendto'), bendTime = opt('bendtime');
  if (bendTo > 0) t.pitchBend = { to: bendTo, ...(bendTime != null ? { time: bendTime } : {}) }; else delete t.pitchBend;
  const detune = num('detune');
  if (detune) t.detune = detune; else delete t.detune;
  const formants = _parseFormants(el('formants')?.value);
  if (formants) t.formants = formants; else delete t.formants;
  const colour = el('noisecolour')?.value;
  if (colour && colour !== 'white') t.noise = colour; else delete t.noise;
  const width = Math.min(1, num('width'));
  if (width > 0) t.width = width; else delete t.width;
  const pan = Math.max(-1, Math.min(1, num('pan')));
  if (pan) t.pan = pan; else delete t.pan;
  return t;
}

// The filter block, with its gain. Gain is kept only when set, so a filter
// authored without one round-trips as it was.
function _readFilter(prefix) {
  const el = (k) => document.getElementById(`${prefix}-${k}`);
  const num = (k, fb) => { const e = el(k); if (!e) return fb; const v = parseFloat(e.value); return isNaN(v) ? fb : v; };
  const g = el('filtergain'), gain = g && g.value.trim() !== '' ? parseFloat(g.value) : NaN;
  return {
    type: el('filtertype')?.value || 'lowpass', freq: num('filterfreq', 4000), q: num('filterq', 1),
    ...(num('filterto', 0) > 0 ? { to: num('filterto', 0), time: num('filtertime', 0.2) } : {}),
    ...(Number.isFinite(gain) ? { gain } : {}),
  };
}

function readInstrumentLikeConfig(prefix, extra) {
  const num = (id, fallback) => { const v = parseFloat(document.getElementById(id).value); return isNaN(v) ? fallback : v; };
  const prev = _ilPrev[prefix] || {};
  const fm = _readFmBlock(prefix, prev.fm);
  const echoMix = num(`${prefix}-echomix`, 0);
  // Start from what the row had, so keys this form has no field for survive.
  const out = { ...prev };
  delete out.fm; delete out.echo; delete out.drive;
  Object.assign(out, {
    adsr: { a: num(`${prefix}-a`, 0.01), d: num(`${prefix}-d`, 0.05), s: num(`${prefix}-s`, 0.7), r: num(`${prefix}-r`, 0.15) },
    // Sweep keys are omitted entirely when To is 0, so a static filter keeps the
    // exact shape it had before sweeps existed rather than gaining `to:0` noise.
    filter: _readFilter(prefix),
    vibrato: { rate: num(`${prefix}-vibrate`, 0), depth: num(`${prefix}-vibdepth`, 0) },
    tremolo: { rate: num(`${prefix}-tremrate`, 0), depth: num(`${prefix}-tremdepth`, 0) },
    ...(fm ? { fm } : {}),
    ...(echoMix > 0 ? { echo: { mix: echoMix, delay: num(`${prefix}-echodelay`, 0.18), feedback: num(`${prefix}-echofb`, 0.35) } } : {}),
    ...(num(`${prefix}-drive`, 0) > 0 ? { drive: num(`${prefix}-drive`, 0) } : {}),
    noiseMix: num(`${prefix}-noisemix`, 0),
    gain: num(`${prefix}-gain`, 1),
  });
  _applyLayerExtras(prefix, out);
  return Object.assign(out, extra || {});
}

// ── SFX multi-layer editor ────────────────────────────────────────────────────

let _sfxLayers = [];

function _sfxDefaultLayer() {
  return { waveform: 'square', freq: 440, noiseMix: 0, gain: 1, delay: 0,
    adsr: { a: 0.01, d: 0.05, s: 0.7, r: 0.15 },
    filter: { type: 'lowpass', freq: 4000, q: 1 },
    vibrato: { rate: 0, depth: 0 }, tremolo: { rate: 0, depth: 0 },
  };
}

// A struck layer: `modes` and no waveform. The engine reads only its gain, delay and pan, and given
// a waveform it plays that and never rings, so it gets neither the defaults nor the full form.
const _sfxStruck = (l) => !!l?.modes && !l.waveform;

function _sfxInitLayers(config) {
  const fill = (l) => (_sfxStruck(l) ? { ...l } : { ..._sfxDefaultLayer(), ...l });
  if (Array.isArray(config?.layers) && config.layers.length) {
    _sfxLayers = config.layers.map(fill);
  } else {
    _sfxLayers = [fill(config || {})];
  }
}

function _sfxLayerSummary(layer) {
  const parts = [];
  if (_sfxStruck(layer)) parts.push('struck', (layer.modes.partials || []).map(q => Math.round(q.freq)).join('/') + 'Hz');
  else {
    if ((layer.noiseMix || 0) > 0) parts.push(`noise×${layer.noiseMix}`);
    else parts.push(layer.waveform || 'square');
    parts.push(`${layer.freq ?? 440}Hz`);
  }
  if ((layer.delay || 0) > 0) parts.push(`+${layer.delay}s`);
  parts.push(`gain:${layer.gain ?? 1}`);
  return parts.join(' · ');
}

// The fields of a struck layer: the three the engine reads.
function _sfxStruckFields(layer, p) {
  return `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:8px">
      <div class="field"><label>Gain</label><input id="${p}-gain" type="number" step="0.05" min="0" value="${layer.gain ?? 1}"></div>
      <div class="field"><label>Delay (s)</label><input id="${p}-delay" type="number" step="0.01" min="0" value="${layer.delay ?? 0}"></div>
      <div class="field"><label>Pan (-1 to 1)</label><input id="${p}-pan" type="number" step="0.05" min="-1" max="1" value="${layer.pan ?? 0}"></div>
    </div>
    <div style="font-size:11px;color:var(--text-dim)">A struck object, ringing at its own partials. It has no waveform, envelope or filter, and its partials aren't edited here.</div>`;
}

function _sfxRenderLayers() {
  const container = document.getElementById('sfx-layers-container');
  if (!container) return;
  container.innerHTML = _sfxLayers.map((layer, li) => {
    const p = `sfxl${li}`;
    return `<div style="border:1px solid var(--border);border-radius:4px;margin-bottom:6px;overflow:hidden" id="sfxl-wrap-${li}">
      <div style="background:var(--bg3);padding:5px 10px;display:flex;align-items:center;gap:8px;cursor:pointer" onclick="_sfxToggleLayer(${li})">
        <span style="font-size:10px;font-weight:700;color:var(--accent);min-width:54px">Layer ${li + 1}</span>
        <span style="font-size:10px;color:var(--text-dim);flex:1">${_sfxLayerSummary(layer)}</span>
        <button class="action-btn" style="font-size:9px;padding:2px 7px" onclick="event.stopPropagation();_sfxPreviewLayer(${li})">▶</button>
        <button class="action-btn danger" style="font-size:9px;padding:2px 7px" onclick="event.stopPropagation();_sfxRemoveLayer(${li})">✕</button>
      </div>
      <div id="${p}-body" style="padding:10px;display:none">
        ${_sfxStruck(layer) ? _sfxStruckFields(layer, p) : `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-bottom:10px">
          <div class="field"><label>Waveform</label><select id="${p}-wave">${WAVEFORMS.map(w => `<option value="${w}" ${(layer.waveform || 'square') === w ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
          <div class="field"><label>Frequency (Hz)</label><input id="${p}-freq" type="number" min="20" value="${layer.freq ?? 440}"></div>
          <div class="field"><label>Delay (s) <span style="color:var(--text-dim);font-weight:400" title="Seconds before this layer starts, relative to when the SFX plays">⏱</span></label>
            <input id="${p}-delay" type="number" step="0.01" min="0" value="${layer.delay ?? 0}">
          </div>
          <div class="field"><label>Envelope${_help('Linear ramps, or exponential: a struck sound dies exponentially, a hard transient then a short tail (decay = about where it is 26 dB down).')}</label>
            <select id="${p}-curve"><option value="linear" ${layer.adsr?.curve === 'exp' ? '' : 'selected'}>linear</option><option value="exp" ${layer.adsr?.curve === 'exp' ? 'selected' : ''}>exponential</option></select>
          </div>
        </div>
        ${instrumentLikeConfigFields(layer, p)}`}
      </div>
    </div>`;
  }).join('');
  // Auto-expand if only one layer
  if (_sfxLayers.length === 1) {
    const body = document.getElementById('sfxl0-body');
    if (body) body.style.display = '';
  }
  // Wire each layer's ADSR/filter viz (canvas id `sfxlN-viz`).
  _sfxLayers.forEach((_, li) => _wireAudioViz(`sfxl${li}`));
}

window._sfxToggleLayer = function(li) {
  const body = document.getElementById(`sfxl${li}-body`);
  if (!body) return;
  body.style.display = body.style.display === 'none' ? '' : 'none';
  if (body.style.display !== 'none') _refreshAudioViz(`sfxl${li}`); // canvas sizes from 0 while hidden
};

window._sfxRemoveLayer = function(li) {
  _sfxSaveOpenLayers();
  _sfxLayers.splice(li, 1);
  _sfxRenderLayers();
};

window._sfxPreviewLayer = function(li) {
  _sfxSaveOpenLayers();
  const layer = _sfxLayers[li];
  if (!layer) return;
  window.AudioEngine?.init();
  const duration = parseFloat(document.getElementById('am-sfx-duration')?.value) || 0.4;
  window.AudioEngine?.playSfx({ priority: 9, category: _previewCategory('sfx', document.getElementById('am-cat')?.value), config: { duration, layers: [{ ...layer, delay: 0 }] } });
};

// Flush any open layer form fields back into _sfxLayers before re-rendering.
function _sfxSaveOpenLayers() {
  const num = (id, fb) => { const el = document.getElementById(id); if (!el) return fb; const v = parseFloat(el.value); return isNaN(v) ? fb : v; };
  _sfxLayers.forEach((layer, li) => {
    const p = `sfxl${li}`;
    const body = document.getElementById(`${p}-body`);
    if (!body || body.style.display === 'none') return;
    if (_sfxStruck(layer)) {
      layer.gain = num(`${p}-gain`, layer.gain ?? 1);
      layer.delay = num(`${p}-delay`, 0);
      const pan = Math.max(-1, Math.min(1, num(`${p}-pan`, 0)));
      if (pan) layer.pan = pan; else delete layer.pan;
      return;
    }
    layer.waveform = document.getElementById(`${p}-wave`)?.value || 'square';
    layer.freq = num(`${p}-freq`, 440);
    layer.delay = num(`${p}-delay`, 0);
    const fm = _readFmBlock(p, layer.fm);
    const echoMix = num(`${p}-echomix`, 0);
    // (the curve is kept: a struck sound decays exponentially, `curve: 'exp'`)
    const curve = document.getElementById(`${p}-curve`)?.value;
    layer.adsr = { a: num(`${p}-a`, 0.01), d: num(`${p}-d`, 0.05), s: num(`${p}-s`, 0.7), r: num(`${p}-r`, 0.15), ...(curve === 'exp' ? { curve: 'exp' } : {}) };
    layer.filter = _readFilter(p);
    _applyLayerExtras(p, layer);
    layer.vibrato = { rate: num(`${p}-vibrate`, 0), depth: num(`${p}-vibdepth`, 0) };
    layer.tremolo = { rate: num(`${p}-tremrate`, 0), depth: num(`${p}-tremdepth`, 0) };
    const drv = num(`${p}-drive`, 0);
    if (drv > 0) layer.drive = drv; else delete layer.drive;
    layer.noiseMix = num(`${p}-noisemix`, 0);
    layer.gain = num(`${p}-gain`, 1);
    if (fm) layer.fm = fm; else delete layer.fm;
    if (echoMix > 0) layer.echo = { mix: echoMix, delay: num(`${p}-echodelay`, 0.18), feedback: num(`${p}-echofb`, 0.35) }; else delete layer.echo;
  });
}

function _sfxReadAllLayers() {
  _sfxSaveOpenLayers();
  return _sfxLayers.map(layer => {
    const clean = { ...layer };
    if (!clean.vibrato?.rate) delete clean.vibrato;
    if (!clean.tremolo?.rate) delete clean.tremolo;
    if (!clean.delay) delete clean.delay;
    return clean;
  });
}

window._sfxAddLayer = function() {
  _sfxSaveOpenLayers();
  _sfxLayers.push(_sfxDefaultLayer());
  _sfxRenderLayers();
  // Auto-expand the new layer
  const newIdx = _sfxLayers.length - 1;
  const body = document.getElementById(`sfxl${newIdx}-body`);
  if (body) body.style.display = '';
};

function categoryOptions(current) {
  return AUDIO_CATEGORIES.map(c => `<option value="${c}" ${current === c ? 'selected' : ''}>${c}</option>`).join('');
}

function openAudioModal(tab, row) {
  // Reset any leftover width from a previous songs/grid modal
  document.querySelector('#generic-modal .modal-card').style.width = '';
  const isNew = !row.id;
  const modal = document.getElementById('generic-modal');
  document.getElementById('modal-title').textContent = `${isNew ? 'New' : 'Edit'}: ${row.name || tab}`;
  const body = document.getElementById('modal-body');

  if (tab === 'samples') {
    const num = (id, fb) => { const v = parseFloat(document.getElementById(id)?.value); return isNaN(v) ? fb : v; };
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
        <div class="field"><label>Name</label><input id="smp-name" value="${row.name || ''}"></div>
        <div class="field"><label>Category</label><select id="smp-cat">${categoryOptions(row.category || 'environment')}</select></div>
        <div class="field"><label>Priority (1-10)${_help('When many samples play at once, lower-priority ones are dropped first (voice-stealing).')}</label><input id="smp-priority" type="number" min="1" max="10" value="${row.priority ?? 5}"></div>
      </div>
      ${isNew ? `<div class="field" style="margin-top:10px"><label>Audio File <span style="color:var(--text-dim);font-weight:400">(mp3, wav, ogg)</span></label>
        <input type="file" id="smp-file" accept="audio/*"></div>`
        : `<div style="margin-top:10px;padding:8px;background:var(--bg3);border-radius:3px;font-size:11px;color:var(--text-dim)">Audio data already stored. To replace, delete and re-upload.</div>`}
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-top:10px">
        <div class="field"><label>Base Note (MIDI, 60=C4)${_help('MIDI note the sample was recorded at; playback pitches relative to this.')}</label><input id="smp-basenote" type="number" min="0" max="127" value="${row.base_note ?? 60}"></div>
        <div class="field"><label>SNES Rate (Hz)${_help('Downsample rate — lower = grittier, more retro SNES flavour.')}</label><select id="smp-rate">
          ${[8000, 11025, 16000, 22050, 32000].map(r => `<option value="${r}" ${(row.snes_rate ?? 16000) == r ? 'selected' : ''}>${r}</option>`).join('')}
        </select></div>
        <div class="field"><label>SNES Bits${_help('Bit-depth crush (dithered): 4-bit is BRR-like and lo-fi, 8-bit keeps more fidelity. "Off" plays the source untouched — use it for clean SFX like thunder.')}</label><select id="smp-bits">
          <option value="0" ${row.snes_bits === 0 ? 'selected' : ''}>Off (full quality)</option>
          <option value="4" ${row.snes_bits == 4 ? 'selected' : ''}>4-bit (BRR-like)</option>
          <option value="8" ${(row.snes_bits ?? 8) == 8 ? 'selected' : ''}>8-bit (more fidelity)</option>
        </select></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;margin-top:10px">
        <div class="field"><label>Echo Mix (0–1)${_help('Wet/dry blend of the sample echo effect.')}</label><input id="smp-echo" type="number" step="0.05" min="0" max="1" value="${row.echo_mix ?? 0}"></div>
        <div class="field"><label>Loop Start (sec)${_help('Seconds into the sample where the sustain loop begins.')}</label><input id="smp-loopstart" type="number" step="0.01" min="0" value="${row.loop_start ?? 0}"></div>
        <div class="field"><label>Loop End (sec, 0=off)${_help('Seconds where the loop ends and jumps back to loop start. 0 disables looping.')}</label><input id="smp-loopend" type="number" step="0.01" min="0" value="${row.loop_end ?? 0}"></div>
      </div>
      <div style="margin-top:12px;font-size:11px;font-weight:600;color:var(--text-dim)">ADSR envelope</div>
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr 1fr;gap:10px;margin-top:6px">
        <div class="field"><label>Attack</label><input id="smp-a" type="number" step="0.01" min="0" value="${row.config?.adsr?.a ?? 0.01}"></div>
        <div class="field"><label>Decay</label><input id="smp-d" type="number" step="0.01" min="0" value="${row.config?.adsr?.d ?? 0}"></div>
        <div class="field"><label>Sustain</label><input id="smp-s" type="number" step="0.05" min="0" max="1" value="${row.config?.adsr?.s ?? 1}"></div>
        <div class="field"><label>Release</label><input id="smp-r" type="number" step="0.01" min="0" value="${row.config?.adsr?.r ?? 0.3}"></div>
        <div class="field"><label>Gain (0–1)</label><input id="smp-gain" type="number" step="0.05" min="0" max="1" value="${row.config?.gain ?? 1}"></div>
      </div>
      <div class="field" style="display:flex;align-items:center;gap:10px;margin-top:10px">
        <input type="checkbox" id="smp-enabled" ${row.enabled !== 0 ? 'checked' : ''}>
        <label for="smp-enabled" style="margin:0;cursor:pointer">Enabled</label>
      </div>`;
    document.getElementById('modal-save').onclick = async () => {
      const name = document.getElementById('smp-name').value.trim();
      if (!name) { toast('Name is required', true); return; }
      const reqBody = {
        name, category: document.getElementById('smp-cat').value,
        priority: parseInt(document.getElementById('smp-priority').value) || 5,
        base_note: parseInt(document.getElementById('smp-basenote').value) || 60,
        snes_rate: parseInt(document.getElementById('smp-rate').value) || 16000,
        // 0 = "Off (full quality)" is a valid value — don't let `|| 8` swallow it.
        snes_bits: (() => { const b = parseInt(document.getElementById('smp-bits').value); return Number.isFinite(b) ? b : 8; })(),
        echo_mix: num('smp-echo', 0),
        loop_start: num('smp-loopstart', 0),
        loop_end: num('smp-loopend', 0),
        config: { adsr: { a: num('smp-a', 0.01), d: num('smp-d', 0), s: num('smp-s', 1), r: num('smp-r', 0.3) }, gain: num('smp-gain', 1) },
        enabled: document.getElementById('smp-enabled').checked ? 1 : 0,
      };
      if (isNew) {
        const file = document.getElementById('smp-file')?.files[0];
        if (!file) { toast('Audio file is required', true); return; }
        reqBody.mime_type = file.type || 'audio/mpeg';
        reqBody.data = await new Promise((res, rej) => {
          const reader = new FileReader();
          reader.onload = () => res(reader.result.split(',')[1]);
          reader.onerror = rej;
          reader.readAsDataURL(file);
        });
      }
      const r = isNew ? await API('/audio/samples', 'POST', reqBody) : await API(`/audio/samples/${row.id}`, 'PUT', reqBody);
      if (r?.error) { toast(r.error, true); return; }
      if (!isNew) window.AudioEngine?.clearSampleCache(row.id);
      toast(isNew ? 'Sample uploaded' : 'Sample updated');
      closeModal(); loadPanel('audio');
    };
  } else if (tab === 'instruments') {
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
        <div class="field"><label>Name</label><input id="am-name" value="${row.name || ''}"></div>
        <div class="field"><label>Category</label><select id="am-cat">${categoryOptions(row.category || 'misc')}</select></div>
        <div class="field"><label>Waveform</label><select id="am-wave">${WAVEFORMS.map(w => `<option value="${w}" ${(row.waveform || 'square') === w ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
      </div>
      <div class="field" style="margin-top:10px"><label>Sample <span style="color:var(--text-dim);font-weight:400">(if set, sample is used instead of synthesized waveform)</span></label>
        <select id="am-sample">${_assetOptions(_audioData.samples, row.sample_id, '— synth only —')}</select>
      </div>
      ${instrumentLikeConfigFields(row.config, 'am')}
      <div class="field" style="display:flex;align-items:center;gap:14px;margin-top:10px">
        <button type="button" class="action-btn" id="am-preview" style="padding:4px 14px">▶ Preview</button>
        <span><input type="checkbox" id="am-enabled" ${row.enabled !== 0 ? 'checked' : ''}>
        <label for="am-enabled" style="margin:0;cursor:pointer">Enabled</label></span>
      </div>`;
    _wireAudioViz('am');
    document.getElementById('am-preview').onclick = _previewInstrumentForm;
    document.getElementById('modal-save').onclick = async () => {
      const name = document.getElementById('am-name').value.trim();
      if (!name) { toast('Name is required', true); return; }
      const reqBody = {
        name, category: document.getElementById('am-cat').value, waveform: document.getElementById('am-wave').value,
        sample_id: document.getElementById('am-sample').value || null,
        config: readInstrumentLikeConfig('am'), enabled: document.getElementById('am-enabled').checked ? 1 : 0,
      };
      const r = isNew ? await API('/audio/instruments', 'POST', reqBody) : await API(`/audio/instruments/${row.id}`, 'PUT', reqBody);
      if (r?.error) { toast(r.error, true); return; }
      toast(isNew ? 'Instrument created' : 'Instrument updated');
      closeModal(); loadPanel('audio');
    };
  } else if (tab === 'sfx') {
    _sfxInitLayers(row.config);
    _sfxCuePrev = row.config || {};
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;margin-bottom:14px">
        <div class="field"><label>Name</label><input id="am-name" value="${row.name || ''}"></div>
        <div class="field"><label>Category</label><select id="am-cat">${categoryOptions(row.category || 'misc')}</select></div>
        <div class="field"><label>Priority (1-10)${_help('When too many sounds play at once, lower-priority SFX are dropped first (voice-stealing).')}</label><input id="am-priority" type="number" min="1" max="10" value="${row.priority ?? 5}"></div>
        <div class="field"><label>Duration (sec)${_help('Total length of the SFX; layers play within this window.')}</label><input id="am-sfx-duration" type="number" step="0.05" min="0.05" value="${row.config?.duration ?? 0.4}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 3fr;gap:12px;margin-bottom:14px">
        <div class="field"><label>Reverb Send (0-1)${_help("How much of this cue goes to the room's reverb. Blank uses its bus's send (1 for sfx and ambient, 0.45 for tv, none for ui). 0 is fully dry.")}</label><input id="am-send" type="number" step="0.05" min="0" max="1" value="${row.config?.send ?? ''}"></div>
      </div>
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px">
        <span style="font-size:11px;font-weight:600;color:var(--accent);letter-spacing:1px;text-transform:uppercase">Layers</span>
        <button class="action-btn" style="font-size:10px;padding:3px 10px" onclick="_sfxAddLayer()">+ Add Layer</button>
      </div>
      <div id="sfx-layers-container"></div>
      <div class="field" style="display:flex;align-items:center;gap:14px;margin-top:10px">
        <button type="button" class="action-btn" id="am-preview" style="padding:4px 14px" title="Play the full multi-layer sound with the current unsaved values">▶ Preview</button>
        ${row.id ? `<button type="button" class="action-btn" style="padding:4px 14px" onclick="openInRack('sfx','${row.id}')" title="Open the saved sound in the Rack (unsaved edits here are dropped)">🎛 Open in Rack</button>` : ''}
        <span><input type="checkbox" id="am-enabled" ${row.enabled !== 0 ? 'checked' : ''}>
        <label for="am-enabled" style="margin:0;cursor:pointer">Enabled</label></span>
      </div>`;
    _sfxRenderLayers();
    document.getElementById('am-preview').onclick = _previewSfxForm;
    document.getElementById('modal-save').onclick = async () => {
      const name = document.getElementById('am-name').value.trim();
      if (!name) { toast('Name is required', true); return; }
      const layers = _sfxReadAllLayers();
      const duration = parseFloat(document.getElementById('am-sfx-duration').value) || 0.4;
      const config = _sfxConfig(layers, duration);
      const reqBody = {
        name, category: document.getElementById('am-cat').value,
        priority: parseInt(document.getElementById('am-priority').value) || 5,
        config, enabled: document.getElementById('am-enabled').checked ? 1 : 0,
      };
      const r = isNew ? await API('/audio/sfx', 'POST', reqBody) : await API(`/audio/sfx/${row.id}`, 'PUT', reqBody);
      if (r?.error) { toast(r.error, true); return; }
      toast(isNew ? 'Created' : 'Updated');
      closeModal(); loadPanel('audio');
    };
  } else if (tab === 'ambient') {
    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px">
        <div class="field"><label>Name</label><input id="am-name" value="${row.name || ''}"></div>
        <div class="field"><label>Category</label><select id="am-cat">${categoryOptions(row.category || 'misc')}</select></div>
        <div class="field"><label>Priority (1-10)${_help('Higher-priority ambience wins when zones overlap; keep background beds low.')}</label><input id="am-priority" type="number" min="1" max="10" value="${row.priority ?? 1}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px">
        <div class="field"><label>Waveform</label><select id="am-wave">${WAVEFORMS.map(w => `<option value="${w}" ${(row.config?.waveform || 'square') === w ? 'selected' : ''}>${w}</option>`).join('')}</select></div>
        <div class="field"><label>Base Frequency (Hz)</label><input id="am-freq" type="number" min="20" value="${row.config?.freq ?? 440}"></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:10px">
        <div class="field"><label>Reverb Send (0-1)${_help("How much of this bed goes to the room's reverb. Blank uses the ambient bus's send of 1. 0 is fully dry.")}</label><input id="am-send" type="number" step="0.05" min="0" max="1" value="${row.config?.send ?? ''}"></div>
      </div>
      ${instrumentLikeConfigFields(row.config, 'am')}
      <div class="field" style="display:flex;align-items:center;gap:18px;margin-top:10px">
        <button type="button" class="action-btn" id="am-preview" style="padding:4px 14px" title="Loop this ambience for 4s with the current unsaved values">▶ Preview</button>
        <span><input type="checkbox" id="am-enabled" ${row.enabled !== 0 ? 'checked' : ''}> <label for="am-enabled" style="margin:0;cursor:pointer">Enabled</label></span>
        <span><input type="checkbox" id="am-loop" ${row.loop !== 0 ? 'checked' : ''}> <label for="am-loop" style="margin:0;cursor:pointer">Loop</label></span>
      </div>`;
    _wireAudioViz('am');
    document.getElementById('am-preview').onclick = _previewAmbientForm;
    document.getElementById('modal-save').onclick = async () => {
      const name = document.getElementById('am-name').value.trim();
      if (!name) { toast('Name is required', true); return; }
      const extra = { waveform: document.getElementById('am-wave').value, freq: parseFloat(document.getElementById('am-freq').value) || 440 };
      const config = readInstrumentLikeConfig('am', extra);
      const send = _readSend();
      if (send != null) config.send = send; else delete config.send;
      const reqBody = {
        name, category: document.getElementById('am-cat').value, priority: parseInt(document.getElementById('am-priority').value) || 5,
        config, enabled: document.getElementById('am-enabled').checked ? 1 : 0,
        loop: document.getElementById('am-loop').checked ? 1 : 0,
      };
      const r = isNew ? await API('/audio/ambient', 'POST', reqBody) : await API(`/audio/ambient/${row.id}`, 'PUT', reqBody);
      if (r?.error) { toast(r.error, true); return; }
      toast(isNew ? 'Created' : 'Updated');
      closeModal(); loadPanel('audio');
    };
  } else if (tab === 'songs') {
    _sqInjectCss();
    _sqInit(row);
    _sqPlaying = false;
    window.AudioEngine?.stopMusic();

    const modalCard = document.querySelector('#generic-modal .modal-card');
    modalCard.style.width = 'min(90vw, 1100px)';

    body.innerHTML = `
      <div style="display:grid;grid-template-columns:1fr 1fr 1fr 1fr;gap:12px;margin-bottom:12px">
        <div class="field"><label>Name</label><input id="sg-name" value="${row.name || ''}"></div>
        <div class="field"><label>Category</label><select id="sg-cat">${categoryOptions(row.category || 'misc')}</select></div>
        <div class="field"><label>Tempo (BPM)${_help('Beats per minute; each bar is 16 steps, 4 steps per beat.')}</label><input id="sg-tempo" type="number" min="40" max="300" value="${row.tempo ?? 120}"></div>
        <div class="field"><label>Priority (1-10)${_help('Higher-priority music can interrupt lower when multiple songs are triggered.')}</label><input id="sg-priority" type="number" min="1" max="10" value="${row.priority ?? 5}"></div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px">
        <button id="sq-vgrid" class="sq-vtab sq-vtab-on">⊞ Grid</button>
        <button id="sq-vjson" class="sq-vtab">{ } JSON</button>
        <span id="sq-stats" style="font-size:10px;color:var(--text-dim);margin-left:10px"></span>
        <button id="sq-play" class="action-btn" style="margin-left:auto;padding:3px 14px">▶ Play</button>
      </div>
      <div id="sq-vg">
        <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
          <span style="font-size:10px;color:var(--text-dim)">Bars:</span>
          <button id="sq-bsub" class="action-btn" style="padding:2px 10px">−</button>
          <span id="sq-bcnt" style="font-size:12px;min-width:24px;text-align:center">${_sqBars}</span>
          <button id="sq-badd" class="action-btn" style="padding:2px 10px">+</button>
          <span style="font-size:10px;color:var(--text-dim);margin-left:8px">Click empty cell → place note &nbsp;·&nbsp; Click filled cell → edit/clear</span>
        </div>
        <div id="sq-grid" style="display:flex;border:1px solid var(--border);border-radius:4px;overflow:hidden;max-height:52vh"></div>
        <button class="action-btn" id="sq-addch" style="margin-top:8px">+ Add Channel</button>
      </div>
      <div id="sq-vj" style="display:none">
        <div class="field"><label>Instrument IDs <span style="font-weight:400;color:var(--text-dim)">(comma-separated)</span></label>
          <input id="sg-instids" value="${(row.instrument_ids || []).join(', ')}"></div>
        <div class="field" style="margin-top:10px"><label>Channels JSON</label>
          <textarea id="sg-channels" rows="10" style="resize:vertical;font-family:monospace;font-size:10px">${JSON.stringify(row.channels || [], null, 2)}</textarea>
        </div>
      </div>
      <div class="field" style="display:flex;align-items:center;gap:10px;margin-top:10px">
        <input type="checkbox" id="sg-enabled" ${row.enabled !== 0 ? 'checked' : ''}>
        <label for="sg-enabled" style="margin:0;cursor:pointer">Enabled</label>
      </div>`;

    _sqRender();
    _sqUpdateStats();

    document.getElementById('sq-play').onclick = _sqTogglePlay;
    document.getElementById('sg-tempo').addEventListener('input', _sqUpdateStats);

    document.getElementById('sq-vgrid').onclick = () => {
      _sqView = 'grid';
      document.getElementById('sq-vg').style.display = '';
      document.getElementById('sq-vj').style.display = 'none';
      document.getElementById('sq-vgrid').classList.add('sq-vtab-on');
      document.getElementById('sq-vjson').classList.remove('sq-vtab-on');
      _sqRender();
    };
    document.getElementById('sq-vjson').onclick = () => {
      _sqView = 'json';
      document.getElementById('sq-vg').style.display = 'none';
      document.getElementById('sq-vj').style.display = '';
      document.getElementById('sq-vgrid').classList.remove('sq-vtab-on');
      document.getElementById('sq-vjson').classList.add('sq-vtab-on');
      document.getElementById('sg-instids').value = _sqGetInstrumentIds().join(', ');
      document.getElementById('sg-channels').value = JSON.stringify(_sqCh, null, 2);
    };

    document.getElementById('sq-badd').onclick = () => {
      _sqBars++;
      _sqCh = _sqCh.map(ch => [...ch, ...new Array(16).fill(null)]);
      document.getElementById('sq-bcnt').textContent = _sqBars;
      _sqUpdateStats();
      _sqRender();
    };
    document.getElementById('sq-bsub').onclick = () => {
      if (_sqBars <= 1) return;
      _sqBars--;
      const n = _sqBars * 16;
      _sqCh = _sqCh.map(ch => ch.slice(0, n));
      document.getElementById('sq-bcnt').textContent = _sqBars;
      _sqUpdateStats();
      _sqRender();
    };
    document.getElementById('sq-addch').onclick = () => {
      if (_sqCh.length >= MAX_CHANNELS) { toast(`Channel limit is ${MAX_CHANNELS}`, true); return; }
      _sqCh.push(new Array(_sqBars * 16).fill(null));
      _sqRender();
    };

    document.getElementById('modal-save').onclick = async () => {
      const name = document.getElementById('sg-name').value.trim();
      if (!name) { toast('Name is required', true); return; }
      let channels, instrumentIds;
      if (_sqView === 'json') {
        try { channels = JSON.parse(document.getElementById('sg-channels').value || '[]'); }
        catch { toast('Channels must be valid JSON', true); return; }
        instrumentIds = document.getElementById('sg-instids').value.split(',').map(s => s.trim()).filter(Boolean);
      } else {
        channels = _sqCh;
        instrumentIds = _sqGetInstrumentIds();
      }
      // A MOD-imported song carries a real loop point + per-channel pan that this
      // grid editor doesn't expose — preserve them on edit instead of silently
      // resetting to a full-length mono loop. Hand-authored songs (no pan) keep the
      // original behaviour: loop the whole pattern.
      const isMod = !isNew && Array.isArray(row.channel_pan) && row.channel_pan.length > 0;
      const fullEnd = Math.max(0, (channels[0]?.length || 0) - 1);
      const reqBody = {
        name, category: document.getElementById('sg-cat').value,
        tempo: parseInt(document.getElementById('sg-tempo').value) || 120,
        priority: parseInt(document.getElementById('sg-priority').value) || 5,
        loop_start: isMod ? (row.loop_start ?? 0) : 0,
        loop_end: isMod ? (row.loop_end ?? fullEnd) : fullEnd,
        instrument_ids: instrumentIds,
        channels,
        channel_pan: Array.isArray(row.channel_pan) ? row.channel_pan : [],
        // the grid doesn't edit swing yet; keep what the song has
        swing: row.swing ?? null,
        enabled: document.getElementById('sg-enabled').checked ? 1 : 0,
      };
      const r = isNew ? await API('/audio/songs', 'POST', reqBody) : await API(`/audio/songs/${row.id}`, 'PUT', reqBody);
      if (r?.error) { toast(r.error, true); return; }
      toast(isNew ? 'Song created' : 'Song updated');
      modalCard.style.width = '';
      _sqPlaying = false; window.AudioEngine?.stopMusic(); _sqClearPlayhead();
      closeModal(); loadPanel('audio');
    };
  }

  modal.style.display = 'flex';
}
