import { state } from './state.js';
import { sendCmd } from './net.js';
import { appendHtml, appendMsg, releaseScrollLock } from './render.js';
import { MARKUP_HELP_HTML, STATUS_TEMPLATE } from './markup.js';
import { appendToWhisperLog, sendToActiveTab } from './panels/whisper.js';
import { openMusicPlayerPanel, isPianoKeysLive } from './panels/lazy-views.js';
import { DISCORD_INVITE } from './panels/links.js';
import { hotkeyClaims } from '../../shared/keybinds.js';
import { isFlightSimActive, isCockpitHudActive } from './panels/lazy-views.js';
import { isHangarBayWalkActive } from './panels/lazy-views.js';
// THE CAB owns A/Z/X/C, the arrows, the comma and the full stop — nearly the whole letter row.
// Without this guard every one of them is also a printable character, so the auto-focus below
// pulled the caret into the command box on the first press and the rest of the drive went into it
// as 'aaaaaaaaazzzzzzzz'. Every other panel that owns the keyboard is already listed here; the cab
// was the one that never was.
import { isCabActive } from './panels/lazy-views.js';
import { isFreelookActive } from './panels/lazy-views.js';
import { seatHoldsKeyboard } from './panels/seat-keys.js';
import { toggleAutoWalk, startAutoWalk, cancelAutoWalk, isAutoWalkPromptPending, answerAutoWalkPrompt } from './panels/minimap.js';
import { runMacroByName, runMacroByKey, runMacro, abortMacros } from './panels/smartbar-macros.js';
import { runAccessibilityCommand } from './a11y-command.js';
import { shush } from './logreader.js';
import { completeInput, resetCompletion } from './complete.js';
import { runHighlightCommand, openFindBar, exportTranscript } from './logtools.js';
import { runTriggerCommand, runAliasCommand, runTimerCommand, runStateCommand, runRouteCommand, expandAlias, stopAllTimers, cancelWaits } from './automation.js';
import { expandSpeedwalk } from './speedwalk.js';
import { runVarsCommand } from './varscommand.js';

// ⚠ THROUGH window, BECAUSE windshield.js IS LAZY. Importing it here would load the whole flight
// renderer at boot for a debug verb; the module installs `__murmuration` when a view opens it.
const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
// Grid y grows SOUTH (map-text.js: dy < 0 is north), so atan2 on the raw grid deltas is a
// clockwise bearing from east.
const compassOf = (dx, dy) => COMPASS[((Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) % 8) + 8) % 8];
// `.thermals` — on / off draws every thermal column as rings in whatever view is open; with no
// argument it reports what the last frame found and the lift under your aircraft. Client-only,
// like `.murmur`: it moves the picture and nothing else.
function runThermalsCommand(arg) {
  const tune = typeof window !== 'undefined' ? window.__wsTune : null;
  if (arg === 'on' || arg === 'off') {
    const on = arg === 'on';
    if (tune) tune.thermalDebug = on ? 1 : 0; else window.__thermalDebugPending = on;
    appendMsg(on ? 'Thermal columns shown as rings: orange strong, yellow moderate, pale weak.' + (tune ? '' : ' They appear when a view opens.')
      : 'Thermal columns hidden.', 'system');
    return;
  }
  if (arg && arg !== 'status') { appendMsg('Usage: .thermals [on|off]. No argument reports what the view found.', 'system'); return; }
  const st = window.__thermalStats ? window.__thermalStats() : null;
  if (!st) { appendMsg('No view has loaded yet. Open the cockpit, the cab, free look or a telescope, then try again.', 'system'); return; }
  const lines = [];
  if (st.why === 'no sun') lines.push('No thermals now: they need daytime sun, and rain, storms and fog stop them.');
  else if (st.why === 'no map') lines.push('No view is drawing the world yet.');
  else lines.push(`${st.cols} live column${st.cols === 1 ? '' : 's'} in view range, ${st.caps} with a cumulus cap, ${st.devils} dust devil${st.devils === 1 ? '' : 's'}.`);
  const h = window.__thermalHere;
  if (h && Date.now() - h.at < 3000) {
    const l = Math.round(h.lift || 0);
    lines.push(`Air under you: ${l > 0 ? '+' : ''}${l} ft/min (${l > 150 ? 'rising' : l < -50 ? 'sinking' : 'still'}), at ${Math.round(h.alt)} ft, climbing ${Math.round(h.vs)} ft/min.`);
  }
  lines.push(`Rings are ${tune && tune.thermalDebug ? 'on' : 'off'} (.thermals on / .thermals off).`);
  appendMsg(lines.join(' '), 'system');
}

function runMurmurCommand(arg) {
  const on = !(arg === 'off' || arg === 'stop');
  const fn = typeof window !== 'undefined' ? window.__murmuration : null;
  if (!fn) {
    window.__murmurPending = on;
    appendMsg(on ? 'Murmuration armed. It starts when a view opens: cockpit, cab, free look or a telescope.'
      : 'Murmuration disarmed.', 'system');
    return;
  }
  const r = fn(on);
  if (!on) { appendMsg('Murmuration off. The starlings are back on the clock.', 'system'); return; }
  const h = r.hour != null ? ` The sky is pinned at ${Math.floor(r.hour)}:${String(Math.round((r.hour % 1) * 60)).padStart(2, '0')}.` : '';
  appendMsg('Starlings up.' + h + ' Type .murmur off to let them go.', 'system');
  // The renderer only knows where they are after it has drawn a frame with the lever on.
  setTimeout(() => {
    const near = r.near();
    if (!near) {
      const why = r.why && r.why();
      appendMsg(why === 'dark' ? 'Too dark to see them. Something else is pinning the hour; clear it with __wsTune.hourForce = null.'
        : 'No view is drawing birds. Open the cockpit, the cab, free look or a telescope.', 'system');
      return;
    }
    if (!near.length) { appendMsg('No starlings in range of here. They keep to streets, parks and rooftops. Try the city.', 'system'); return; }
    appendMsg('Nearest: ' + near.map((q) => `${Math.hypot(q.dx, q.dy).toFixed(1)} tiles ${compassOf(q.dx, q.dy)} (${q.n} birds)`).join(' · ') + '.', 'system');
  }, 500);
}
// The verbs whose arguments are a sentence a human wrote. Imported rather than
// restated: command stacking needs exactly the judgement this list already makes,
// and a second copy would drift into eating somebody's chat message.
import { FREE_TEXT_VERBS } from '/shared/dictation.js';

export function handleClientCommand(cmd, { saveOrigin, notify } = {}) {
  const lower = cmd.toLowerCase();
  // A pending "auto-walk there now? (y/n)" from a manual `gps` plot. y/yes sets
  // off immediately; a plain n/no is consumed silently; anything else lets the
  // prompt lapse and runs as a normal command.
  if (isAutoWalkPromptPending()) {
    if (lower === 'y' || lower === 'yes') { answerAutoWalkPrompt(true); return true; }
    if (lower === 'n' || lower === 'no') { answerAutoWalkPrompt(false); return true; }
    answerAutoWalkPrompt(false);
  }
  // `music boombox` is what a boombox's link in the room text sends; the player's the same either way
  if (lower === 'music' || lower.startsWith('music ')) { openMusicPlayerPanel(); return true; }
  // `discord` — the invite, as a line in the log. Client-side for the same reason
  // `accessibility` is: it is a link to somewhere outside the game, so the server
  // has nothing to say about it and a round trip would only add a way to fail. The
  // URL is imported rather than retyped so the tablet's Discord page and this verb
  // can never drift apart. A real anchor, not a `data-cmd` action-link — those run
  // commands; this one leaves.
  if (lower === 'discord') {
    appendHtml(`<div class="system">The Basin has a bar: `
      + `<a href="${DISCORD_INVITE}" target="_blank" rel="noopener noreferrer">${DISCORD_INVITE}</a><br>`
      + `<span style="color:var(--text-dim)">Who is about right now is on the tablet: Settings → Discord.</span></div>`);
    return true;
  }
  // `accessibility` / `access` / `a11y` — the settings that make the game usable,
  // reachable without the graphical surface you would otherwise need to reach
  // them through. Same reasoning as `displaymode` having no tablet gate: putting
  // the light switch inside the dark room is the oldest mistake in this field.
  // Client-side, because these are localStorage preferences and never touch the
  // server; it prints into #output, so it works at the log rung like anything else.
  if (lower === 'accessibility' || lower.startsWith('accessibility ') ||
      lower === 'access' || lower.startsWith('access ') ||
      lower === 'a11y' || lower.startsWith('a11y ')) {
    // The rung rides along because Sound Detail's default is DERIVED from it
    // rather than stored (see sfxDetail in client/shared/settings.js). Without
    // it the listing would report Limited to a log-rung player who is actually
    // hearing Full.
    appendHtml(runAccessibilityCommand(cmd.replace(/^\S+\s*/, '').trim(),
      { displayRung: state.player?.displayRung }));
    return true;
  }
  // ── The log tools ─────────────────────────────────────────────────────────
  //
  // Client-side because they act on the log the browser is holding, which the
  // server has no copy of and no business having one of.
  //
  // ⚠ `highlight`, `hl` and `find` are BARE verbs, which means they shadow any
  // server verb of the same name forever — a client verb never reaches dispatch.
  // All three were checked against the live registries (builtins, aliases, every
  // plugin's command array) before being taken. Note `search` was NOT free — the
  // strays plugin owns it — which is why finding in the log is `find`.
  if (lower === 'highlight' || lower.startsWith('highlight ') ||
      lower === 'hl' || lower.startsWith('hl ')) {
    runHighlightCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  if (lower === 'find' || lower.startsWith('find ')) {
    openFindBar(cmd.slice(4).trim());
    return true;
  }
  // Dot-prefixed like `.markup` and `.status`: a client-only meta command with no
  // in-world meaning, kept out of the plain verb namespace on purpose.
  if (lower === '.savelog') { exportTranscript(); return true; }
  // A test lever for the starlings: hold them in the air so a murmuration can be looked at on
  // demand. Dot-prefixed with `.savelog` because it is a dev meta-command with no in-world
  // meaning, and client-side because it moves the picture and nothing else.
  if (lower === '.murmur' || lower.startsWith('.murmur ')) { runMurmurCommand(lower.slice(7).trim()); return true; }
  // Thermals debug: the columns as rings out of any view, and what the lift is doing right now.
  if (lower === '.thermals' || lower.startsWith('.thermals ')) { runThermalsCommand(lower.slice(9).trim()); return true; }
  // Automation. Same collision rule as the log tools above — all four were
  // checked against the live registries and none is claimed by the engine or any
  // plugin. `set`/`unset` are deliberately NOT client verbs: they are macro-script
  // segments (smartbar-macros.js classify()), so `set` typed at the box is still
  // free for the game to use one day.
  if (lower === 'trigger' || lower.startsWith('trigger ') ||
      lower === 'triggers' || lower.startsWith('triggers ')) {
    runTriggerCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  if (lower === 'alias' || lower.startsWith('alias ') ||
      lower === 'aliases' || lower.startsWith('aliases ')) {
    runAliasCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  if (lower === 'timer' || lower.startsWith('timer ') ||
      lower === 'timers' || lower.startsWith('timers ')) {
    runTimerCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  // `on <condition> = <commands>` — a rule that watches your vitals rather than
  // the text. Its own verb rather than a kind of trigger, because it is fed by
  // structured state and not by lines, and collapsing the two would mean one
  // surface with two grammars.
  if (lower === 'on' || lower.startsWith('on ')) {
    runStateCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  if (lower === 'route' || lower.startsWith('route ') ||
      lower === 'routes' || lower.startsWith('routes ')) {
    runRouteCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  if (lower === 'vars' || lower.startsWith('vars ')) {
    runVarsCommand(cmd.replace(/^\S+\s*/, ''));
    return true;
  }
  // `echo <text>` prints a local line — never sent to the server. Handy on its
  // own and the same verb macros use to surface information.
  if (lower === 'echo' || lower.startsWith('echo ')) { appendMsg(cmd.slice(4).trim(), 'system'); return true; }
  // `macro <name>` runs a saved smartbar macro by its label (client-side).
  if (lower === 'macro' || lower.startsWith('macro ')) {
    const name = cmd.slice(5).trim();
    if (!name) { if (notify) notify('Usage: macro <name>'); return true; }
    runMacroByName(name);
    return true;
  }
  // `auto` toggles GPS route auto-walk (a client-side stepper, not a server verb).
  // `auto on` / `auto off` are the explicit engage/disengage forms — deterministic
  // regardless of current state, so a macro can drive auto-walk without fighting
  // the toggle's parity (bare `auto` flips whatever state it finds).
  if (lower === 'auto') { toggleAutoWalk(); return true; }
  if (lower === 'auto on') { startAutoWalk(); return true; }
  if (lower === 'auto off') { cancelAutoWalk('Auto-walk stopped.'); return true; }
  // `stop` halts client-side automation — an in-progress auto-walk and/or any
  // running macro. Only when neither is active does it fall through to the
  // server's unified stop (combat, following, plugin actions).
  if (lower === 'stop') {
    const walkStopped = cancelAutoWalk('Auto-walk stopped.');
    const macroStopped = abortMacros();
    // Timers too, and switched OFF rather than merely unscheduled. `stop` that
    // leaves the thing which RESTARTS the automation running reads as broken —
    // the commands come back three seconds later and nothing explains why.
    const timersStopped = stopAllTimers();
    const waitsStopped = cancelWaits();
    if (macroStopped) appendMsg('Macros stopped.', 'system');
    if (timersStopped) appendMsg(`${timersStopped} timer(s) stopped.`, 'system');
    if (waitsStopped) appendMsg(`${waitsStopped} script(s) waiting on a line gave up.`, 'system');
    if (walkStopped || macroStopped || timersStopped || waitsStopped) return true;
  }
  if (lower === '.markup') {
    const whisperShown = appendToWhisperLog(MARKUP_HELP_HTML);
    if (!whisperShown) appendHtml(MARKUP_HELP_HTML);
    return true;
  }
  if (lower === '.status') {
    sendToActiveTab(STATUS_TEMPLATE);
    return true;
  }
  if (lower.startsWith('.describe ') || lower === '.describe') {
    const text = cmd.slice(10).trim();
    if (!text) {
      if (notify) notify('Usage: .describe <your description> (max 200 chars)');
      return true;
    }
    if (text.length > 200) {
      if (notify) notify(`Description too long (${text.length}/200 chars).`);
      return true;
    }
    if (saveOrigin) {
      saveOrigin(text).then(ok => {
        if (ok && notify) notify('Description updated.');
      });
    }
    return true;
  }
  return false;
}

// Everything the Enter key does with a finished command line: history, clearing
// the box, the client-verb branch, then the server.
//
// Extracted so voice input (dictation.js) submits through the SAME path rather
// than a parallel one. A second submit path is how a spoken command quietly
// stops answering the auto-walk prompt, or stops being remembered by ArrowUp —
// divergences nobody notices until the person relying on them reports it.
let _submitOpts = {};
export function submitCommand(cmd) {
  const line = String(cmd || '').trim();
  if (!line) return;
  // Acting says you are done listening to the last thing. Without this the only
  // way to skip a long room description being read aloud is to sit through it,
  // and a reader you have to wait out is one you end up fighting.
  shush();
  // …and for the same reason, acting says you are done reading back: snap the log
  // to the tail and start following again. Otherwise the answer to the command you
  // just typed lands somewhere below the fold and the game looks like it ignored you.
  releaseScrollLock();
  // ⚠ HISTORY REMEMBERS WHAT WAS TYPED, not what it expanded to. ArrowUp giving
  // you back `attack the rusted enforcer` when you typed `k enf` makes the alias
  // useless the second time — the whole point of it is the short form.
  state.cmdHistory.unshift(line);
  state.historyIdx = -1;
  const input = document.getElementById('cmd-input');
  if (input) input.value = '';
  // Aliases rewrite the line before anything else sees it, so an alias can expand
  // to a client verb (`k` → `macro fight`) as readily as to a server one. One
  // pass, no re-expansion — see expandAlias().
  //
  // An alias may expand to a `;`-chained script, which is why this hands off to
  // the macro runner rather than to sendCmd: a single command is a one-segment
  // script, and routing both through one path means an alias and a macro cannot
  // drift apart in what they support.
  const aliased = expandAlias(line);
  let effective = aliased === null ? line : aliased;
  // Speedwalk expands AFTER aliases, so an alias may produce one, and BEFORE the
  // stacking test, because what it produces is a stack. `3n2e` → `north;north;
  // north;east;east`, which then walks through the ordinary runner with its
  // ordinary pacing — the same path a macro takes, so movement resolves
  // room-by-room rather than being fired at the server all at once.
  const walked = expandSpeedwalk(effective);
  if (walked) effective = walked;
  if (isStacked(effective)) { runMacro(effective, null); return; }
  const single = effective.replace(/;;/g, ';');
  if (handleClientCommand(single, _submitOpts)) return;
  sendCmd(single);
}

// ── Command stacking ────────────────────────────────────────────────────────
//
// `n;n;e` is three commands. The oldest convenience in the genre, and the one
// this client conspicuously lacked: `;` worked inside a macro and nowhere else,
// so typing it at the box sent one nonsense string to the server.
//
// ⚠ The trap is `say meet me at the bar; I'll be late`. Splitting that turns half
// of somebody's sentence into a command, and it is the single commonest thing a
// player types with a semicolon in it. So free-text verbs are NEVER split — and
// the list of them is not written here, it is FREE_TEXT_VERBS from the shared
// dictation module, which exists for exactly this judgement ("everything after
// these is a sentence a human wrote"). Two copies of that list would drift, and
// the drift would show up as a player's chat message being eaten.
//
// ⚠ `;;` anywhere is a LINE-LEVEL escape: the line is not split at all, and each
// `;;` collapses to one `;`. Deliberately NOT a per-separator escape, which is what
// it looks like it ought to be — the macro runner splits the script itself, so an
// escaped semicolon smuggled through inside a segment would just be split by
// `runMacro` a moment later and the escape would silently not work. A line-level
// switch is the version that is actually true.
export function isStacked(line) {
  const verb = String(line).trim().split(/\s+/)[0].toLowerCase();
  if (FREE_TEXT_VERBS.has(verb)) return false;
  if (String(line).includes(';;')) return false;
  return String(line).includes(';');
}

// ── Recent commands, for a thumb ─────────────────────────────────────────────
// ArrowUp walks the history on a keyboard; a phone has no ArrowUp, so every repeat
// (`attack enforcer` again, `drink canteen` again, the same `tell` to the same
// person) was the whole command typed out a second time. The ↺ beside the command
// box lists the last few distinct commands: tap one to send it through
// submitCommand (the same path Enter takes, so aliases, macros and history all
// behave), or ✎ to put it in the box and change it first. Shown on the compact
// layout only; styles.css.
const RECENT_MAX = 8;
function recentDistinct() {
  const seen = new Set(), out = [];
  for (const c of state.cmdHistory) {
    const k = String(c || '').trim();
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
    if (out.length >= RECENT_MAX) break;
  }
  return out;
}
function initRecentCommands(input) {
  const btn = document.getElementById('recent-cmds-btn');
  const host = document.getElementById('input-area');
  if (!btn || !host) return;
  let pop = null;
  const outside = (e) => { if (pop && !pop.contains(e.target) && e.target !== btn) close(); };
  function close() {
    pop?.remove(); pop = null;
    btn.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', outside, true);
  }
  btn.addEventListener('click', () => {
    if (pop) { close(); return; }
    pop = document.createElement('div');
    pop.id = 'recent-cmds';
    pop.setAttribute('role', 'menu');
    pop.setAttribute('aria-label', 'Recent commands');
    const list = recentDistinct();
    if (!list.length) {
      const empty = document.createElement('div');
      empty.className = 'rc-empty';
      empty.textContent = 'Nothing sent yet.';
      pop.appendChild(empty);
    }
    for (const c of list) {
      const row = document.createElement('div');
      row.className = 'rc-row';
      const run = document.createElement('button');
      run.type = 'button'; run.className = 'rc-run'; run.setAttribute('role', 'menuitem');
      run.textContent = c;
      run.addEventListener('click', () => { close(); submitCommand(c); });
      const edit = document.createElement('button');
      edit.type = 'button'; edit.className = 'rc-edit';
      edit.setAttribute('aria-label', `Edit before sending: ${c}`);
      edit.textContent = '✎';
      edit.addEventListener('click', () => {
        close();
        input.value = c;
        input.focus();
        input.setSelectionRange?.(c.length, c.length);
      });
      row.append(run, edit);
      pop.appendChild(row);
    }
    pop.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); btn.focus(); } });
    host.appendChild(pop);
    btn.setAttribute('aria-expanded', 'true');
    document.addEventListener('pointerdown', outside, true);
    pop.querySelector('button')?.focus({ preventScroll: true });
  });
}

export function initInput({ saveOrigin, notify } = {}) {
  const input = document.getElementById('cmd-input');
  _submitOpts = { saveOrigin, notify };
  initRecentCommands(input);

  // Any ordinary edit retires a running completion cycle (complete.js rule 3).
  input.addEventListener('input', resetCompletion);

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      submitCommand(input.value);
    } else if (e.key === 'Tab') {
      // preventDefault ONLY when something was completed. An empty box, or a word
      // nothing matches, lets Tab do what Tab does and move focus out — a command
      // box you cannot leave by keyboard is a keyboard trap, and this one sits in
      // front of every other control on the page.
      if (completeInput(input, e.shiftKey)) e.preventDefault();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (state.historyIdx < state.cmdHistory.length - 1) { state.historyIdx++; input.value = state.cmdHistory[state.historyIdx]; }
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (state.historyIdx > 0) { state.historyIdx--; input.value = state.cmdHistory[state.historyIdx]; }
      else { state.historyIdx = -1; input.value = ''; }
    }
  });

  // ── Macro key bindings ────────────────────────────────────────────────────
  //
  // F1–F9 and the numpad, bound per macro in the manager. Its own listener rather
  // than a branch of the auto-focus one below, because the guards are different in
  // both directions: a macro key SHOULD fire while the caret is in the command box
  // (that is the point — you are typing and you hit F3), and must NOT fire while a
  // panel owns the keyboard.
  //
  // The flight sim and the cab are checked because their keys are the letter row,
  // not the F-row — but a panel that has taken the keyboard has taken it, and a
  // macro walking the player home mid-landing is not a feature.
  document.addEventListener('keydown', (e) => {
    if (!/^(F[1-9]|Numpad[0-9])$/.test(e.code)) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;   // browser/OS combinations
    if (document.getElementById('auth-screen')?.style.display !== 'none') return;
    if (isFlightSimActive() || isCockpitHudActive() || isHangarBayWalkActive()
      || isCabActive() || isPianoKeysLive()) return;
    // NumLock off sends Numpad codes for the arrows and Home/End; honouring those
    // would fire a macro when somebody meant to move the caret.
    if (e.code.startsWith('Numpad') && e.key.length !== 1) return;
    if (runMacroByKey(e.code)) e.preventDefault();
  });

  // Auto-focus when user types anywhere outside input/textarea and auth screen is hidden
  document.addEventListener('keydown', (e) => {
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (document.getElementById('auth-screen').style.display !== 'none') return;
    // ⚠ THE DERIVED ONE, AND IT IS WHY THE WHEELHOUSE WAS NEVER ON THE LIST BELOW. Every entry
    // under this line is a panel somebody remembered to name here, which is a list that is wrong
    // the day a sixth seat ships — and it already was: the helm reads Esc and O off the window and
    // is not named, so a letter pressed at the wheel pulled focus into the command box and typed
    // itself. `seatHoldsKeyboard()` asks the live page instead — a 3-D seat is mounted and the
    // caret is not in something you type into — which is exactly the test every seat's own key
    // handler makes, so it cannot disagree with what actually happens to the key. See seat-keys.js.
    if (seatHoldsKeyboard()) return;
    // The flight sim owns the keyboard (A/Z throttle, Q/E/S views, R/F flaps, …) — don't
    // yank focus into the command box on those single-key presses.
    if (isFlightSimActive()) return;
    // The cockpit/charter cabin HUD owns the keyboard too (Q/E swivel the passenger
    // view); it focuses its own pane, so don't yank focus back into the command box
    // on the next keystroke — that's what turns a charter ride into command spam.
    if (isCockpitHudActive()) return;
    // The hangar walk-around inspect owns W/A/S/D (its own free camera) — don't steal
    // focus into the command box, or its keydown handler bails on the focused input.
    if (isHangarBayWalkActive()) return;
    // …and driving the thing is the same claim as walking round it.
    if (isCabActive()) return;
    // The detached camera owns the same letters the cab does — W/A/S/D fly it, Q/E turn it — and it
    // is the one seat that opens on a SERVER MESSAGE rather than on a keypress, so nothing about it
    // announces itself to this list the way the others did.
    // ⚠ AND THE COST IS NOT THE MISSING FOCUS. The press is delivered to the body and flies the
    // camera; the focus then moves here, and the RELEASE for that key is addressed to an INPUT and
    // dropped by the panel's own typing guard. The key is never let go of: the shot swings at 62°/s
    // for the rest of the session with nothing held down and nothing on screen to say why.
    if (isFreelookActive()) return;
    // WASD keyboard movement owns the keys while armed — don't pull focus into
    // the command box (the window-capture handler in main.js drives movement).
    if (state.wasdMove) return;
    // The piano owns the letter rows while its keys are live — every one of them
    // is a note. It hands the keyboard back on Escape or on blur, and says so on
    // the panel, so this never traps anyone.
    if (isPianoKeysLive()) return;
    // A letter the player made a hotkey (Settings → Controls, keybinds.js) is that hotkey's, not the command box's.
    if (hotkeyClaims(e)) return;
    if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      input.focus();
    }
  });
}
