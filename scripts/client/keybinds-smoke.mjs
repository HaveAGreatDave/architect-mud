// The keymapper's registry (client/shared/keybinds.js) holds together: ids unique, every group listed, no two
// default keys clash, no default refused, every action's id read somewhere in the client, and a rebind moves a seat's
// key and a hotkey as the handlers expect. docs/reference/keybinds.md
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const store = {};
globalThis.localStorage = { getItem: (k) => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: (k) => { delete store[k]; } };

const K = await import('../../client/shared/keybinds.js');
const fails = [];
const check = (what, ok, detail = '') => { if (!ok) fails.push(what + (detail ? ': ' + detail : '')); };

// the table
const ids = new Set();
for (const a of K.KEY_ACTION_LIST) {
  check(`id ${a.id} is unique`, !ids.has(a.id));
  ids.add(a.id);
  check(`${a.id} has a listed group`, K.KEY_GROUPS.includes(a.group), a.group);
  if (!a.fixed && a.def) check(`${a.id}'s default is allowed`, !K.refuseReason(a.id, a.def), K.refuseReason(a.id, a.def));
}
check('no two default keys clash', K.allConflicts().length === 0, JSON.stringify(K.allConflicts()));

// every action is read somewhere: a seat by its context and default letter, a hotkey by its id
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.js')) files.push(p); } };
walk(join(ROOT, 'client', 'game', 'js'));
walk(join(ROOT, 'tools', 'claude-chat'));
const src = files.map((f) => readFileSync(f, 'utf8')).join('\n');
for (const a of K.KEY_ACTION_LIST) {
  if (a.fixed) continue;
  if (a.ctx === 'global') check(`hotkey ${a.id} is read in the client`, src.includes(`'${a.id}'`));
}
for (const ctx of new Set(K.KEY_ACTION_LIST.filter((a) => a.ctx !== 'global').map((a) => a.ctx))) {
  const reads = src.includes(`'${ctx}')`) || src.includes(`"${ctx}")`) || (ctx === 'fight' && src.includes("'fight.belt'"));
  check(`seat context ${ctx} is read through keyFor or pressed`, reads);
}

// a rebind: the seat reads the moved key as its default letter, and the old key as nothing
const ev = (code, key, o = {}) => ({ type: 'keydown', code, key, ...o });
check('unchanged: a seat reads e.key', K.keyFor(ev('KeyW', 'w'), 'flight') === 'w');
K.setBindings([['flight.down', 'KeyI'], ['flight.ignition', 'KeyW']]);
check('swap: W reads as ignition', K.keyFor(ev('KeyW', 'w'), 'flight') === 'i');
check('swap: I reads as stick forward', K.keyFor(ev('KeyI', 'i'), 'flight') === 'w');
check('another seat is untouched', K.keyFor(ev('KeyW', 'w'), 'truck') === 'w');
K.setBinding('foot.use', 'KeyJ');
check('moved: the old key does nothing', K.keyFor(ev('KeyF', 'f'), 'foot') === '');
check('moved: an alternate still works', K.keyFor(ev('ArrowUp', 'ArrowUp'), 'foot') === 'arrowup');
check('Shift with a sign reads as the sign', K.keyFor(ev('Slash', '?', { shiftKey: true }), 'truck') === '?');
K.setBinding('voice.ptt', 'KeyV');
check('a hotkey on its new key', K.hotkey(ev('KeyV', 'v'), 'voice.ptt'));
check('a hotkey on a letter never fires while typing', !K.hotkey(ev('KeyV', 'v', { target: { tagName: 'INPUT', type: 'text' } }), 'voice.ptt'));
check('the old hotkey is gone', !K.hotkey(ev('F8', 'F8'), 'voice.ptt'));
check('a clash names every action on the key', K.conflictsFor('voice.ptt', 'KeyV').some((a) => a.id === 'foot.outside'));
check('stored with the settings', JSON.parse(store.architect_settings || '{}').keys?.['voice.ptt'] === 'KeyV');
check('refused: Ctrl+W', !!K.refuseReason('ui.photo', 'Ctrl+KeyW'));
check('refused: a modifier on a seat key', !!K.refuseReason('foot.use', 'Shift+KeyF'));
K.resetAllBindings();
check('reset all', K.bindingOf('voice.ptt') === 'F8' && !JSON.parse(store.architect_settings || '{}').keys);

if (fails.length) {
  console.error(`✗ keybinds smoke — ${fails.length} failure(s):\n  ` + fails.join('\n  '));
  process.exit(1);
}
console.log(`✓ keybinds smoke — ${K.KEY_ACTION_LIST.length} actions`);
