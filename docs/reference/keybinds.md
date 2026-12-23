# Keybinds and the keymapper

**Status: built (2026-12-22).** Players see and move the game's keys in Tablet → Settings → Controls. Desktop only: with the compact flag set (a phone or a touch tablet) the page isn't offered.

## The registry

`client/shared/keybinds.js` is the one list of the keys the game binds. Each action has an id (`voice.ptt`), a label, a group (Voice, Interface, On foot, Flight…), a context, a default key and the key the player chose. A binding is a string of modifiers and the physical key's `KeyboardEvent.code`: `F8`, `Ctrl+KeyF`, `Ctrl+Shift+KeyM`, `Shift` for a modifier on its own, `''` for no key.

Only the keys a player changed are stored, as `keys` in the settings blob (`architect_settings` in localStorage), beside `audio`. So they're kept per browser, like every other setting. `applySettings` hands them to `window._applyKeys`, which main.js uses to keep its own copy of the settings in step (it saves that copy whole) and to tell the registry. A change made in another tab arrives the same way, through the `storage` event.

A tool that loads only on some machines adds its own row with `registerKeyAction` when it loads: the recorder (Ctrl+F12, local only) and the F1 chat with Claude (`tools/claude-chat`). Those rows appear only where the tool runs.

## Reading a key

There are two ways, and every key in the table goes through one of them.

- **`hotkey(e, id)`** for a global hotkey (push to talk, quick say, photo mode, the perf meter, find in the log, voice input, the clouds). It matches the key and the exact modifiers; Cmd counts as Ctrl. `hotkeyUp(e, id)` is the release, on the main key alone.
- **`keyFor(e, ctx)`** for a seat or view whose handler compares `e.key` letters (`'w'`, `'f'`, `' '`): on foot, the free camera, the Under, the cockpit, the cab, the boat, the podracer and text-mode WASD. It hands back the letter of the *default* key of whichever action the press is bound to, so the handler's own comparisons keep working after a rebind. A key whose action moved away reads as `''`. With nothing moved in that context it's `e.key` lowercased, exactly as before, so a player who changed nothing sees no difference.

`pressed(e, id)` matches a seat key by its code alone; the fight's belt slots use it.

A key that types a character (a letter, a digit, a sign, Space) never fires a hotkey while the caret is in a text box, the command line or anything contenteditable. A caller that handles typing itself passes `{ typing: true }` (quick say, which shuts from its own box; Ctrl+F, which works from the command line). The seats keep their own typing guards. `hotkeyClaims(e)` lets input.js leave a key that's a player's hotkey alone instead of pulling focus into the command box.

## Contexts and clashes

A seat's keys only clash with keys in the same context (or its parent: the Under is under the free camera) and with global hotkeys, which fire everywhere. Fighting is its own context: a fight's keys win while you're in one. Two global hotkeys clash on the same combination; in a seat a key clashes whatever its modifiers, except a global hotkey with Ctrl or Alt, which no seat takes. `allConflicts()` must be empty for the defaults, and `scripts/client/keybinds-smoke.mjs` (in the client gate group) fails if it isn't.

An action can carry `alt` keys that do the same thing and can't be moved (the arrows beside WASD), and `fixed` with the reason it can't be moved at all (Shift to run is read off the Shift key itself; a card numbers its own lines 2 to 9; macros are set on each macro). Fixed rows are shown with a lock, and they count in clashes.

## Keys that can't be bound

`refuseReason(id, binding)` says why, and the keymapper shows it and keeps listening:

- Escape (always cancels and closes), Enter (sends what you type), Tab (moves between controls).
- Keys the browser or system takes first: F5, F11, Ctrl+W, Ctrl+T, Ctrl+N, Ctrl+R, Ctrl+L, Ctrl+Tab, Alt+F4, the developer tools, copy, cut, paste, select all and undo, the system and menu keys, and the locks.
- In a seat, any modifier: walking, driving and flying keys take a single key, since a seat reads the key alone. F keys and the number pad stay for macros and the game's hotkeys.
- A global hotkey can be Ctrl, Alt or Shift alone only if it's held, like push to talk. Alt with a letter opens the browser's menus on some systems.

## The keymapper

`client/game/js/panels/keymapper.js` and its sheet `keymapper.css`, loaded when the Controls page opens (`#tos-keymap` in tablet-os.js). A search over labels, groups and key names; the groups in table order, each row the action, a hint, and its key drawn as keycaps.

- Click a row (or Enter on it) and press the new key. Holding Ctrl, Alt or Shift shows the combination as it's built; letting go of a lone modifier binds it, where that's allowed. Escape cancels; the row's Clear leaves the action with no key.
- A key in use says which action has it. Swap gives that action this one's old key (offered when there's one other and the old key suits it); "Use it here" clears the others.
- A changed row has a bar down its left and a ↺ that puts the default back. Reset all puts every key back, on a second click: the first asks how many keys it will reset.
- The listener is `beginCapture` in keybinds.js, on the window in the capture phase from the moment the module loads, so it runs before every other key handler and the key it takes reaches nobody else. If the page goes away while it listens (the tablet shuts), the next key stops it.

## Not in the table

The keys inside a dialog, list or minigame are that panel's own interface and stay fixed: Escape, Enter and the arrows in menus, the lockpick, the piano, the synthesis and splice labs, the text puzzles, the photo mode's posing keys, the fight's part picker, the charter cabin's Q and E, the Echelon's text helm, and the login terminal's F keys.

Hints written into the game's prose still name the default keys in places (a toast in the cockpit, the free camera's hint). Voice's own hint reads the registry (`keyText`), and the server's voice help says "your talk key (F8 unless you changed it)", since the server can't know the browser's keys.
