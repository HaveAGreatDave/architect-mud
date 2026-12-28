// The keymapper's registry: every key the game binds, what it does, and the key the player moved it to.
// docs/reference/keybinds.md
//
// An action has an id, a label, a group, a context and a default key. A binding is a string: the
// modifiers, then the physical key by its KeyboardEvent.code, joined with '+' ('F8', 'Ctrl+KeyF',
// 'Ctrl+Shift+KeyM', 'Shift' for a modifier alone, '' for no key at all). Only the keys a player
// changed are stored, in the settings blob as `keys` (client/shared/settings.js), beside `audio`.
//
// Two ways to read a key:
//   hotkey(e, id)   a global hotkey: true when the event is that action's key, exact modifiers
//   keyFor(e, ctx)  a seat or view whose handler compares e.key letters ('w', 'f', ' '): it hands
//                   back the letter of the DEFAULT key of whichever action the press is bound to, so
//                   the handler's own comparisons keep working after a rebind. With nothing moved in
//                   that context it's just e.key lowercased, so an unchanged player sees no difference.
//
// A key that would type a character never fires a hotkey while the caret is in a text field.

import { loadSettings, saveSettings } from './settings.js';

// Contexts. A seat's actions only clash with keys in the same context, its parent, or 'global'
// (a global hotkey fires everywhere, so it clashes with every context).
const PARENT = { under: 'camera' };

// Groups, in the order the keymapper shows them.
export const KEY_GROUPS = ['Voice', 'Interface', 'Text mode', 'On foot', 'Fighting', 'Free camera', 'The Under',
  'Flight', 'Skydiving', 'Truck', 'Boat', 'Podracer', 'Developer'];

// The character each sign key types, unshifted, on a US keyboard
const CODE_CHAR = {
  Space: ' ', Comma: ',', Period: '.', Slash: '/', Backslash: '\\', BracketLeft: '[', BracketRight: ']',
  Minus: '-', Equal: '=', Backquote: '`', Semicolon: ';', Quote: '\'',
};
const KEY_TO_CODE = Object.fromEntries(Object.entries(CODE_CHAR).map(([c, ch]) => [ch, c]));
Object.assign(KEY_TO_CODE, { Shift: 'Shift', Control: 'Control', Alt: 'Alt', Meta: 'Meta', Escape: 'Escape', Enter: 'Enter', Tab: 'Tab',
  ArrowUp: 'ArrowUp', ArrowDown: 'ArrowDown', ArrowLeft: 'ArrowLeft', ArrowRight: 'ArrowRight', Spacebar: 'Space' });

const ACTIONS = [];
const BY_ID = new Map();

function add(group, ctx, id, label, def, o = {}) {
  const a = { id, label, group, ctx, def, ...o };
  if (a.legacy == null && ctx !== 'global') a.legacy = legacyOf(def);
  ACTIONS.push(a);
  BY_ID.set(id, a);
  return a;
}

// ── The table ─────────────────────────────────────────────────────────────────
// hold: held down rather than pressed (push to talk); loose: an extra Shift still counts
// fixed: shown, never moved, with the reason; alt: other keys that do the same and can't be moved
{
  const g = (group, ctx) => (id, label, def, o) => add(group, ctx, id, label, def, o);
  let a = g('Voice', 'global');
  a('voice.ptt', 'Push to talk', 'F8', { hold: true, loose: true, hint: 'Held, with Voice on' });

  a = g('Interface', 'global');
  a('ui.quickSay', 'Quick say', 'Backquote', { hint: 'In a 3-D view' });
  a('ui.findLog', 'Find in the log', 'Ctrl+KeyF');
  a('ui.dictate', 'Voice input', 'Ctrl+Shift+KeyM', { hint: 'With Voice Input on' });
  a('ui.photo', 'Photo mode', 'F12');
  a('ui.perf', 'Perf meter', 'F3');
  a('ui.clouds', 'Volumetric clouds', 'F9');
  a('ui.macros', 'Macros', 'F1', { fixed: 'F1 to F9 and the number pad, set on each macro in the smart bar', noClash: true });

  a = g('Text mode', 'text');
  a('text.north', 'North', 'KeyW');
  a('text.west', 'West', 'KeyA');
  a('text.south', 'South', 'KeyS');
  a('text.east', 'East', 'KeyD');
  a('text.in', 'In', 'KeyQ');
  a('text.out', 'Out', 'KeyZ');
  a('text.up', 'Up', 'KeyE');
  a('text.down', 'Down', 'KeyC');

  a = g('On foot', 'foot');
  a('foot.forward', 'Walk forward', 'KeyW', { alt: ['ArrowUp'] });
  a('foot.back', 'Walk back', 'KeyS', { alt: ['ArrowDown'] });
  a('foot.left', 'Step left', 'KeyA');
  a('foot.right', 'Step right', 'KeyD');
  a('foot.turnLeft', 'Turn left', 'KeyQ', { alt: ['ArrowLeft'] });
  a('foot.turnRight', 'Turn right', 'KeyE', { alt: ['ArrowRight'] });
  a('foot.run', 'Run', 'Shift', { fixed: 'Running is read off the Shift key itself' });
  a('foot.crouch', 'Crouch', 'KeyC', { alt: ['Control'] });
  a('foot.jump', 'Jump', 'Space');
  a('foot.use', 'Use what you face', 'KeyF');
  a('foot.ride', 'Get in or on a vehicle', 'KeyH');
  a('foot.lines', 'A line on a card', 'Digit2', { fixed: 'The card numbers its own lines', alt: ['Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9'] });
  a('foot.getUp', 'Get up', 'Digit1');
  a('foot.scavenge', 'Scavenge', 'KeyX');
  a('foot.spray', 'Spray can', 'KeyG');
  a('foot.outside', 'Camera behind you', 'KeyV');
  a('foot.mouselook', 'Mouse look on or off', 'KeyU');
  a('foot.pack', 'Pack', 'KeyI');
  a('foot.eat', 'Eat or drink', 'KeyP');
  a('foot.tablet', 'Tablet', 'KeyT');
  a('foot.hud', 'Vitals', 'KeyJ');
  a('foot.arrange', 'Arrange your room', 'KeyB');
  a('foot.light', 'Room light', 'KeyL');
  a('foot.dimDown', 'Dim the light', 'Minus');
  a('foot.dimUp', 'Brighten the light', 'Equal');
  a('foot.tvDown', 'TV channel down', 'BracketLeft');
  a('foot.tvUp', 'TV channel up', 'BracketRight');
  a('foot.stars', 'Star chart (held)', 'KeyK');
  a('foot.close', 'Leave the view', 'KeyO');

  a = g('Fighting', 'fight');
  a('fight.belt1', 'Belt slot 1', 'Digit1');
  a('fight.belt2', 'Belt slot 2', 'Digit2');
  a('fight.belt3', 'Belt slot 3', 'Digit3');
  a('fight.belt4', 'Belt slot 4', 'Digit4');
  a('fight.aim', 'Aim at a body part', 'KeyT');
  a('fight.target', 'Next target', 'Tab', { fixed: 'Tab, as in every game; Shift+Tab goes back' });

  a = g('Free camera', 'camera');
  a('camera.forward', 'Forward', 'KeyW', { alt: ['ArrowUp'] });
  a('camera.back', 'Back', 'KeyS', { alt: ['ArrowDown'] });
  a('camera.left', 'Left', 'KeyA', { alt: ['ArrowLeft'] });
  a('camera.right', 'Right', 'KeyD', { alt: ['ArrowRight'] });
  a('camera.up', 'Up', 'KeyR');
  a('camera.down', 'Down', 'KeyF');
  a('camera.turnLeft', 'Turn left', 'KeyQ');
  a('camera.turnRight', 'Turn right', 'KeyE');
  a('camera.rollLeft', 'Roll left', 'KeyZ');
  a('camera.rollRight', 'Roll right', 'KeyX');
  a('camera.fast', 'Fast (held)', 'Shift');
  a('camera.slow', 'Slow (held)', 'Control');
  a('camera.mouse', 'Free the mouse', 'KeyU');
  a('camera.slower', 'Speed down', 'BracketLeft');
  a('camera.faster', 'Speed up', 'BracketRight');
  a('camera.close', 'Stow the camera', 'KeyO');
  a('camera.marks', 'Nav marks', 'KeyN');
  a('camera.bird', 'Follow a bird', 'KeyB');
  a('camera.stars', 'Star chart (held)', 'KeyC', { alt: ['KeyK'] });

  a = g('The Under', 'under');
  a('under.lamp', 'Head lamp', 'KeyL');
  a('under.ghost', 'See through walls', 'KeyG');

  a = g('Flight', 'flight');
  a('flight.down', 'Stick forward', 'KeyW');
  a('flight.up', 'Stick back', 'KeyS');
  a('flight.rollLeft', 'Roll left', 'KeyA');
  a('flight.rollRight', 'Roll right', 'KeyD');
  a('flight.throttleUp', 'Throttle up', 'KeyR');
  a('flight.throttleDown', 'Throttle down', 'KeyF');
  a('flight.yawLeft', 'Rudder left', 'KeyQ', { alt: ['KeyX', 'Comma'] });
  a('flight.yawRight', 'Rudder right', 'KeyE', { alt: ['KeyC', 'Period'] });
  a('flight.fire', 'Fire, or boost', 'Space');
  a('flight.guns', 'Guns', 'Digit1');
  a('flight.missiles', 'Missiles', 'Digit2');
  a('flight.bombs', 'Bombs', 'Digit3');
  a('flight.flares', 'Flares', 'KeyN');
  a('flight.jettison', 'Jettison', 'KeyJ');
  a('flight.ignition', 'Ignition', 'KeyI');
  a('flight.gear', 'Landing gear', 'KeyG');
  a('flight.flapsDown', 'Flaps down', 'KeyY', { alt: ['Equal'] });
  a('flight.flapsUp', 'Flaps up', 'Minus');
  a('flight.zoom', 'Zoom (held)', 'KeyZ');
  a('flight.stick', 'Mouse stick, or the craft\'s own K', 'KeyK');
  a('flight.lock', 'Lock, or boat mode', 'KeyL');
  a('flight.pit', 'Pit limiter', 'KeyU');
  a('flight.quack', 'Quack (the Drake)', 'KeyT');
  a('flight.dive', 'Dive, or buoyancy', 'KeyB');
  a('flight.outside', 'Outside view', 'KeyV');
  a('flight.lookLeft', 'Look left (held)', 'ArrowLeft');
  a('flight.lookRight', 'Look right (held)', 'ArrowRight');
  a('flight.lookBack', 'Look behind (held)', 'ArrowDown');
  a('flight.lookAhead', 'Look ahead', 'ArrowUp');
  a('flight.apPrev', 'Autopilot: previous target', 'BracketLeft');
  a('flight.apNext', 'Autopilot: next target', 'BracketRight');
  a('flight.apClear', 'Autopilot: clear target', 'Backslash');
  a('flight.gps', 'GPS', 'KeyP');
  a('flight.marks', 'Nav marks', 'KeyM');
  a('flight.freeCam', 'Free camera', 'KeyO');
  a('flight.out', 'Get out (held in the air)', 'KeyH');
  a('flight.deeper', 'Dive deeper', 'PageDown');
  a('flight.shallower', 'Rise', 'PageUp');

  a = g('Skydiving', 'skydive');
  a('sky.forward', 'Tip forward, or front risers', 'KeyW');
  a('sky.back', 'Spread out, or half brakes', 'KeyS');
  a('sky.left', 'Turn left', 'KeyA');
  a('sky.right', 'Turn right', 'KeyD');
  a('sky.dive', 'Head down (held)', 'Shift');
  a('sky.act', 'Open the parachute, then flare', 'Space');
  a('sky.view', 'Your own eyes', 'KeyV');

  a = g('Truck', 'truck');
  a('truck.throttle', 'Throttle', 'KeyA');
  a('truck.brake', 'Brake', 'KeyZ');
  a('truck.steerLeft', 'Steer left', 'KeyX', { alt: ['ArrowLeft'] });
  a('truck.steerRight', 'Steer right', 'KeyC', { alt: ['ArrowRight'] });
  a('truck.clutch', 'Clutch', 'Space');
  a('truck.gearDown', 'Gear down', 'Comma', { alt: ['ArrowDown'] });
  a('truck.gearUp', 'Gear up', 'Period', { alt: ['ArrowUp'] });
  a('truck.split', 'Splitter', 'Slash');
  a('truck.reverse', 'Reverse', 'KeyR');
  a('truck.jake', 'Jake brake', 'KeyJ');
  a('truck.cruise', 'Cruise', 'KeyG');
  a('truck.ignition', 'Ignition (held)', 'KeyK');
  a('truck.park', 'Park brake', 'KeyP');
  a('truck.auto', 'Automatic box (Shift: clutch)', 'KeyM');
  a('truck.horn', 'Horn (held)', 'KeyF');
  a('truck.lights', 'Headlights', 'KeyL');
  a('truck.dome', 'Cab light', 'KeyI');
  a('truck.wipers', 'Wipers', 'KeyW');
  a('truck.outside', 'Outside view', 'KeyV');
  a('truck.out', 'Get out, moving or not', 'KeyH');
  a('truck.lookLeft', 'Look left (held)', 'KeyQ');
  a('truck.lookRight', 'Look right (held)', 'KeyE');
  a('truck.lookBack', 'Look behind (held)', 'KeyS');
  a('truck.damage', 'Damage report', 'KeyD');
  a('truck.galley', 'Galley', 'KeyT');
  a('truck.latch', 'Trailer latch', 'KeyY');
  a('truck.marks', 'Nav marks', 'KeyN');
  a('truck.freeCam', 'Free camera', 'KeyO');

  a = g('Boat', 'boat');
  a('boat.throttleUp', 'Throttle up', 'KeyA');
  a('boat.throttleDown', 'Throttle down', 'KeyZ');
  a('boat.steerLeft', 'Steer left', 'KeyX', { alt: ['Comma', 'ArrowLeft'] });
  a('boat.steerRight', 'Steer right', 'KeyC', { alt: ['Period', 'ArrowRight'] });
  a('boat.nitro', 'Nitro (held)', 'Shift');
  a('boat.trimDown', 'Trim down', 'BracketLeft');
  a('boat.trimUp', 'Trim up', 'BracketRight');
  a('boat.ignition', 'Ignition (held)', 'KeyK');
  a('boat.anchor', 'Anchor', 'KeyB');
  a('boat.berth', 'Berth', 'KeyP');
  a('boat.rod', 'Rod (on sand: shove off)', 'KeyR');
  a('boat.sonar', 'Sounder', 'KeyM');
  a('boat.ride', 'Ride along', 'KeyN');
  a('boat.outside', 'Outside view', 'KeyV');
  a('boat.horn', 'Horn (held)', 'KeyF');
  a('boat.out', 'Get off, moving or not', 'KeyH');
  a('boat.dials', 'Dial lights', 'KeyL');
  a('boat.cabin', 'Cabin light', 'KeyI');
  a('boat.wipers', 'Wipers', 'KeyW');
  a('boat.stab', 'Stabilisers', 'KeyG');
  a('boat.lookLeft', 'Look left', 'KeyQ');
  a('boat.lookRight', 'Look right', 'KeyE');
  a('boat.lookBack', 'Look behind', 'KeyS');

  a = g('Podracer', 'podracer');
  a('pod.throttle', 'Both turbines', 'KeyW', { alt: ['ArrowUp'] });
  a('pod.left', 'Left turbine', 'KeyQ');
  a('pod.right', 'Right turbine', 'KeyE');
  a('pod.steerLeft', 'Steer left', 'KeyA', { alt: ['ArrowLeft'] });
  a('pod.steerRight', 'Steer right', 'KeyD', { alt: ['ArrowRight'] });
  a('pod.brake', 'Air brakes, or reverse', 'KeyS', { alt: ['KeyB', 'ArrowDown'] });
  a('pod.boost', 'Boost', 'Space');
  a('pod.slide', 'Slide (held)', 'Shift');
  a('pod.ignition', 'Ignition', 'KeyK');
  a('pod.camera', 'Camera', 'KeyV');
  a('pod.dock', 'Launch or dock', 'KeyL');
  a('pod.out', 'Get out, moving or not', 'KeyH');
}

// ── Keys a binding can't use ──────────────────────────────────────────────────
const REFUSED = new Map([
  ['Escape', 'Escape always closes and cancels'],
  ['Enter', 'Enter sends what you type'],
  ['Tab', 'Tab moves between controls'],
  ['Meta', 'The system key belongs to the system'],
  ['ContextMenu', 'The menu key belongs to the browser'],
  ['CapsLock', 'Caps Lock stays a lock'], ['NumLock', 'Num Lock stays a lock'], ['ScrollLock', 'Scroll Lock stays a lock'],
  ['PrintScreen', 'Print Screen belongs to the system'],
  ['F5', 'F5 reloads the page'], ['Ctrl+KeyR', 'Ctrl+R reloads the page'], ['Ctrl+Shift+KeyR', 'Ctrl+Shift+R reloads the page'],
  ['F11', 'F11 is the browser\'s full screen'],
  ['Ctrl+KeyW', 'Ctrl+W closes the tab, and no page can stop it'], ['Ctrl+KeyT', 'Ctrl+T opens a tab, and no page can stop it'],
  ['Ctrl+KeyN', 'Ctrl+N opens a window, and no page can stop it'], ['Ctrl+Shift+KeyT', 'Ctrl+Shift+T belongs to the browser'],
  ['Ctrl+Shift+KeyN', 'Ctrl+Shift+N belongs to the browser'], ['Ctrl+Shift+KeyW', 'Ctrl+Shift+W closes the window'],
  ['Ctrl+Tab', 'Ctrl+Tab belongs to the browser'], ['Ctrl+Shift+Tab', 'Ctrl+Shift+Tab belongs to the browser'],
  ['Ctrl+KeyL', 'Ctrl+L belongs to the address bar'], ['Ctrl+KeyQ', 'Ctrl+Q quits some browsers'],
  ['Alt+F4', 'Alt+F4 closes the window'], ['Ctrl+Shift+KeyI', 'Ctrl+Shift+I opens the developer tools'],
  ['Ctrl+Shift+KeyJ', 'Ctrl+Shift+J opens the developer tools'], ['Ctrl+KeyV', 'Ctrl+V pastes'], ['Ctrl+KeyC', 'Ctrl+C copies'],
  ['Ctrl+KeyX', 'Ctrl+X cuts'], ['Ctrl+KeyA', 'Ctrl+A selects everything'], ['Ctrl+KeyZ', 'Ctrl+Z undoes'],
]);

// ── Bindings as strings ───────────────────────────────────────────────────────
export function parseBinding(b) {
  const parts = String(b || '').split('+').filter(Boolean);
  const code = parts.pop() || '';
  const set = new Set(parts);
  return { code, ctrl: set.has('Ctrl'), alt: set.has('Alt'), shift: set.has('Shift') };
}
function joinBinding({ code, ctrl, alt, shift }) {
  return [ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift', code].filter(Boolean).join('+');
}

// The code of a key event, with the two sides of a modifier made one, and a guess from e.key for an
// event that has no code (a synthetic one).
export function codeOf(e) {
  const c = e?.code || '';
  if (/^Shift/.test(c)) return 'Shift';
  if (/^Control/.test(c)) return 'Control';
  if (/^Alt/.test(c)) return 'Alt';
  if (/^(Meta|OS)/.test(c)) return 'Meta';
  if (c) return c;
  const k = e?.key || '';
  if (/^[a-z]$/i.test(k)) return 'Key' + k.toUpperCase();
  if (/^[0-9]$/.test(k)) return 'Digit' + k;
  return KEY_TO_CODE[k] || KEY_TO_CODE[k.toLowerCase()] || k;
}


// What `(e.key).toLowerCase()` reads for this code on a US keyboard: the letter the seats' handlers compare.
function legacyOf(binding) {
  const code = parseBinding(binding).code;
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (CODE_CHAR[code] != null) return CODE_CHAR[code];
  return code.toLowerCase();   // arrowup, shift, control, pagedown, f3
}

// A key that types a character when pressed with nothing but Shift.
const PRINTING = /^(Key[A-Z]|Digit\d|Numpad\d|NumpadDecimal|Space|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)$/;
const printing = (b) => { const p = parseBinding(b); return !p.ctrl && !p.alt && PRINTING.test(p.code); };

// ── What a key is called ──────────────────────────────────────────────────────
const NAMES = {
  Space: 'Space', Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: '\'', Comma: ',', Period: '.', Slash: '/', IntlBackslash: '\\',
  ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→', Control: 'Ctrl', Shift: 'Shift', Alt: 'Alt',
  PageUp: 'Page Up', PageDown: 'Page Down', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert', Home: 'Home', End: 'End',
  NumpadAdd: 'Num +', NumpadSubtract: 'Num -', NumpadMultiply: 'Num *', NumpadDivide: 'Num /', NumpadDecimal: 'Num .', NumpadEnter: 'Num Enter',
};
let layout = null;   // the keyboard's own labels where the browser will say (Chrome: navigator.keyboard)
try { navigator.keyboard?.getLayoutMap?.().then((m) => { layout = m; notify(); }).catch(() => {}); } catch { /* no navigator */ }

export function codeName(code) {
  if (!code) return '';
  const local = layout?.get?.(code);
  if (local && /^(Key|Digit|Backquote|Minus|Equal|Bracket|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)/.test(code)) {
    return local.length === 1 ? local.toUpperCase() : local;
  }
  if (NAMES[code]) return NAMES[code];
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (/^Numpad\d$/.test(code)) return 'Num ' + code.slice(6);
  return code;
}
// The keycaps of a binding, in order: ['Ctrl', 'Shift', 'M']
export function keyParts(b) {
  const p = parseBinding(b);
  if (!p.code) return [];
  return [p.ctrl && 'Ctrl', p.alt && 'Alt', p.shift && 'Shift', codeName(p.code)].filter(Boolean);
}
export const keyLabel = (b) => keyParts(b).join('+');
// The current key of an action as words, for a hint: 'F8', or 'no key'
export const keyText = (id) => keyLabel(bindingOf(id)) || 'no key';

// ── The player's changes ──────────────────────────────────────────────────────
let overrides = {};
try { overrides = { ...(loadSettings().keys || {}) }; } catch { overrides = {}; }
const listeners = new Set();
let tables = new Map();

function notify() {
  tables = new Map();
  for (const fn of listeners) { try { fn(); } catch (err) { console.warn('keybinds listener', err); } }
}
export function onKeybindsChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

// From the settings (applySettings, another tab's save): replace the changes wholesale.
export function setKeyOverrides(obj) {
  const next = obj && typeof obj === 'object' ? { ...obj } : {};
  if (JSON.stringify(next) === JSON.stringify(overrides)) return;
  overrides = next;
  notify();
}

function persist() {
  try {
    const s = loadSettings();
    if (Object.keys(overrides).length) s.keys = { ...overrides }; else delete s.keys;
    saveSettings(s);
  } catch { /* storage blocked: the change lasts the session */ }
  // main.js keeps its own copy of the settings and saves it whole, so it has to hear about this too
  try { window._applyKeys?.({ ...overrides }); } catch { /* no window */ }
  notify();
}

export const keyAction = (id) => BY_ID.get(id) || null;
export const defaultOf = (id) => BY_ID.get(id)?.def ?? '';
export function bindingOf(id) {
  const a = BY_ID.get(id);
  if (!a) return '';
  if (a.fixed) return a.def;
  return Object.prototype.hasOwnProperty.call(overrides, id) ? String(overrides[id]) : a.def;
}
export const isChanged = (id) => !BY_ID.get(id)?.fixed && Object.prototype.hasOwnProperty.call(overrides, id);

// Every action, with its key now, in table order. Pass a context to have only those it clashes with.
export function keyActions() {
  return ACTIONS.map((a) => ({ ...a, key: bindingOf(a.id), changed: isChanged(a.id) }));
}

// A tool that loads only on some machines (the F1 chat, the recorder) adds its key when it loads.
export function registerKeyAction(a) {
  if (!a?.id || BY_ID.has(a.id)) return BY_ID.get(a?.id) || null;
  const r = add(a.group || 'Developer', a.ctx || 'global', a.id, a.label || a.id, a.def || '', a);
  notify();
  return r;
}

export function setBinding(id, b) {
  const a = BY_ID.get(id);
  if (!a || a.fixed) return;
  if (b === a.def) delete overrides[id]; else overrides[id] = b || '';
  persist();
}
export function resetBinding(id) { if (id in overrides) { delete overrides[id]; persist(); } }
export function resetAllBindings() { overrides = {}; persist(); }

// Two changes at once (a swap), saved once.
export function setBindings(pairs) {
  for (const [id, b] of pairs) {
    const a = BY_ID.get(id);
    if (!a || a.fixed) continue;
    if (b === a.def) delete overrides[id]; else overrides[id] = b || '';
  }
  persist();
}

// ── Clashes and refusals ──────────────────────────────────────────────────────
const chain = (ctx) => { const out = [ctx]; while (PARENT[out[out.length - 1]]) out.push(PARENT[out[out.length - 1]]); return out; };
function overlaps(c1, c2) {
  if (c1 === 'global' || c2 === 'global') return true;
  return chain(c1).includes(c2) || chain(c2).includes(c1);
}
// Every key an action holds: its binding, and its fixed extras
const keysOf = (a) => [bindingOf(a.id), ...(a.alt || [])].filter(Boolean);

// Would key `b1` in context `c1` fire where key `b2` in `c2` does? Two global hotkeys clash on the
// same combination. A seat reads the key alone, so there a key clashes with the same key whatever
// its modifiers, except a global hotkey with Ctrl or Alt, which no seat takes.
function clash(b1, c1, b2, c2) {
  if (c1 === 'global' && c2 === 'global') return b1 === b2;
  const p1 = parseBinding(b1), p2 = parseBinding(b2);
  if (p1.code !== p2.code) return false;
  if (c1 === 'global' && (p1.ctrl || p1.alt)) return false;
  if (c2 === 'global' && (p2.ctrl || p2.alt)) return false;
  return true;
}

// The actions that already use `b` where `id` would fire.
export function conflictsFor(id, b) {
  const me = BY_ID.get(id);
  if (!me || !b) return [];
  const out = [];
  for (const o of ACTIONS) {
    if (o.id === id || o.noClash || me.noClash || !overlaps(me.ctx, o.ctx)) continue;
    if (keysOf(o).some((k) => clash(b, me.ctx, k, o.ctx))) out.push(o);
  }
  return out;
}

// Every clash in the table as it stands now: [[a, b], …]. The defaults must have none (keybinds smoke).
export function allConflicts() {
  const out = [];
  ACTIONS.forEach((a, i) => {
    for (const o of ACTIONS.slice(i + 1)) {
      if (a.noClash || o.noClash || !overlaps(a.ctx, o.ctx)) continue;
      if (keysOf(a).some((k) => keysOf(o).some((q) => clash(k, a.ctx, q, o.ctx)))) out.push([a.id, o.id]);
    }
  });
  return out;
}

// Why `b` can't be `id`'s key, or null when it can.
export function refuseReason(id, b) {
  const a = BY_ID.get(id);
  if (!a) return 'No such action';
  if (a.fixed) return a.fixed;
  const p = parseBinding(b);
  if (REFUSED.has(b)) return REFUSED.get(b);
  if (REFUSED.has(p.code)) return REFUSED.get(p.code);
  const modAlone = p.code === 'Control' || p.code === 'Alt' || p.code === 'Shift';
  if (a.ctx === 'global') {
    if (modAlone && !a.hold) return 'Ctrl, Alt or Shift alone only works for a key you hold, like push to talk';
    if (p.code === 'Alt' || p.alt && !p.ctrl && /^Key/.test(p.code)) return 'Alt with a letter opens the browser\'s menus on some systems';
  } else {
    if (p.ctrl || p.alt || p.shift) return 'Keys for walking, driving and flying take a single key, without Ctrl, Alt or Shift';
    if (p.code === 'Alt') return 'Alt alone opens the browser\'s menus on some systems';
    if (/^F\d+$/.test(p.code) || /^Numpad/.test(p.code)) return 'F keys and the number pad are for macros and the game\'s own hotkeys';
  }
  return null;
}

// ── Reading a key ─────────────────────────────────────────────────────────────
let capture = null;   // the keymapper listening for a new key (see beginCapture)

// The caret is somewhere that types: a text box, the command line, a contenteditable
export function typingIn(t) {
  t = t || (typeof document !== 'undefined' ? document.activeElement : null);
  if (!t) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') return !/^(range|checkbox|radio|button|submit|reset|color|file|image)$/i.test(t.type || '');
  return false;
}

// A dead listener (the keymapper's page gone) never holds the keys
function listening() {
  if (capture?.alive && !capture.alive()) capture = null;
  return !!capture;
}

// Is this event action `id`'s key? Exact modifiers (Cmd counts as Ctrl); an action marked loose lets
// an extra Shift through. A key that types never counts while the caret is in a text field, unless
// the caller handles that itself ({ typing: true }).
export function hotkey(e, id, opts = {}) {
  if (listening() && e?.type !== 'keyup') return false;
  const b = bindingOf(id);
  if (!b) return false;
  const p = parseBinding(b), code = codeOf(e);
  if (code !== p.code) return false;
  const a = BY_ID.get(id);
  const ctrl = !!(e.ctrlKey || e.metaKey), alt = !!e.altKey, shift = !!e.shiftKey;
  if (p.code !== 'Control' && ctrl !== p.ctrl) return false;
  if (p.code !== 'Alt' && alt !== p.alt) return false;
  if (p.code !== 'Shift' && shift !== p.shift && !(a?.loose && !p.shift)) return false;
  if (!opts.typing && printing(b) && typingIn(e.target)) return false;
  return true;
}
// A release of action `id`'s key: the main key alone, whatever modifiers have let go first
export function hotkeyUp(e, id) {
  const b = bindingOf(id);
  return !!b && codeOf(e) === parseBinding(b).code;
}
// Is this press action `id`'s key, by the key alone? For a seat that matches by physical key (code).
export function pressed(e, id) {
  if (listening() && e?.type !== 'keyup') return false;
  const b = bindingOf(id);
  return !!b && codeOf(e) === parseBinding(b).code;
}
// Does any global hotkey take this press? (input.js asks before pulling focus into the command box)
export function hotkeyClaims(e) {
  for (const a of ACTIONS) if (a.ctx === 'global' && !a.fixed && hotkey(e, a.id)) return true;
  return false;
}

// The seat tables: for each context, the code a moved action is on now → the letter its handler
// compares, and the letters of the actions moved off their default (a press there does nothing).
function table(ctx) {
  if (tables.has(ctx)) return tables.get(ctx);
  const ctxs = chain(ctx);
  let t = null;
  for (const a of ACTIONS) {
    if (!ctxs.includes(a.ctx) || a.fixed || !isChanged(a.id)) continue;
    t ||= { map: new Map(), dead: new Set() };
    t.dead.add(a.legacy);
  }
  if (t) {
    for (const a of ACTIONS) {
      if (!ctxs.includes(a.ctx) || a.fixed || !isChanged(a.id)) continue;
      const b = bindingOf(a.id);
      if (b && !t.map.has(parseBinding(b).code)) t.map.set(parseBinding(b).code, a.legacy);
    }
  }
  tables.set(ctx, t);
  return t;
}

const PUNCT = /^(Digit\d|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|Semicolon|Quote|Comma|Period|Slash|IntlBackslash)$/;

// The letter a seat's handler should see for this press, in context `ctx` ('foot', 'flight', 'truck'…):
// the default letter of the action the press is bound to; '' for a key whose action moved away;
// otherwise e.key lowercased, as the handler always read it.
export function keyFor(e, ctx) {
  const raw = (e?.key || '').toLowerCase();
  if (listening() && e?.type !== 'keyup') return '';
  const t = table(ctx);
  if (!t) return raw;
  const code = codeOf(e);
  // Shift with a digit or a sign types another sign ('?', '+', '!'), which the handler reads as itself
  if (!(e.shiftKey && PUNCT.test(code)) && t.map.has(code)) return t.map.get(code);
  if (t.dead.has(raw)) return '';
  return raw;
}

// ── Listening for a new key (the keymapper) ───────────────────────────────────
// The listener goes on the window in the capture phase when this module loads. Nearly every module
// that reads keys imports this one, so it loads first and its listener runs before theirs: while the
// keymapper listens, the press it takes reaches nobody else.
//   beginCapture({ onKey(binding, e), onCancel(), onModifiers(parts) }) → stop()
export function beginCapture(h) { capture = h; return () => { if (capture === h) capture = null; }; }
export const capturing = () => listening();

if (typeof window !== 'undefined' && window.addEventListener) {
  let modDown = null;   // a modifier pressed on its own, which becomes the binding if let go alone
  window.addEventListener('keydown', (e) => {
    const h = capture;
    if (!h) return;
    // the keymapper went away while it listened (the tablet shut): stop listening, and the key is everyone's again
    if (h.alive && !h.alive()) { capture = null; modDown = null; return; }
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    const code = codeOf(e);
    if (code === 'Escape') { capture = null; modDown = null; h.onCancel?.(); return; }
    const ctrl = !!(e.ctrlKey || e.metaKey), alt = !!e.altKey, shift = !!e.shiftKey;
    if (code === 'Control' || code === 'Alt' || code === 'Shift' || code === 'Meta') {
      modDown = code;
      h.onModifiers?.([ctrl && 'Ctrl', alt && 'Alt', shift && 'Shift'].filter(Boolean));
      return;
    }
    modDown = null;
    h.onKey?.(joinBinding({ code, ctrl, alt, shift }), e);
  }, true);
  window.addEventListener('keyup', (e) => {
    const h = capture;
    if (!h) return;
    const code = codeOf(e);
    if (modDown && code === modDown) {
      const m = modDown;
      modDown = null;
      if (m === 'Meta') { h.onKey?.('Meta', e); return; }
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { h.onKey?.(m, e); return; }
    }
    h.onModifiers?.([(e.ctrlKey || e.metaKey) && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean));
  }, true);
  window.addEventListener('blur', () => { modDown = null; });
}

// For the keybinds smoke and the console: the table as data
export const KEY_ACTION_LIST = ACTIONS;
