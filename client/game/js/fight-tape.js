// The fight's tape as one line over the input (docs/proposals/fight-timeline.md): who acts next, when, and what they
// mean to do, off the server's `fight_beat`. It never decides anything and never guesses: every time on it is one the
// server sent, counted down here. Shown where no 3-D view is drawing the fight (text, or the log rung); the view gets
// its own panel. Yellow is you, red is them, whatever the theme.

const ACT_LABEL = { attack: 'ATTACK', pow: 'POWER', dodge: 'DODGE', brace: 'BRACE' };
// heavy and guard are another player's (PvP): what they've chosen, never where they're aiming
const INTENT_LABEL = { swing: 'swings', heavy: 'swings heavy', guard: 'guards', wait: 'waits', dazed: 'dazed', down: 'down' };

let el = null;
let tape = null;      // the last fight_beat, its times moved onto this clock
let timer = 0;
let hiddenByView = false;
const STALE_MS = 15000;

function ensureEl() {
  if (el) return el;
  const input = document.getElementById('input-area');
  if (!input) return null;
  el = document.createElement('div');
  el.id = 'fight-tape';
  el.setAttribute('role', 'status');
  el.setAttribute('aria-live', 'off');   // it ticks; the log already says what happened
  el.hidden = true;
  input.parentNode.insertBefore(el, input);
  return el;
}

const secs = (ms) => `${Math.max(0, ms / 1000).toFixed(1)}s`;
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

function paint() {
  if (!el || !tape) return;
  const now = Date.now();
  const you = tape.you;
  const parts = [`<span class="ft-you">YOU ${esc(ACT_LABEL[you.act] || you.act)}${you.act !== 'attack' && !you.ready ? ' (not set)' : ''} <b>${secs(you.at - now)}</b></span>`];
  for (const f of tape.foes) {
    const when = f.intent === 'swing' || f.intent === 'heavy' || f.intent === 'guard' ? ` <b>${secs(f.at - now)}</b>` : '';
    parts.push(`<span class="ft-foe ft-${f.intent}">${esc(f.name)} ${INTENT_LABEL[f.intent] || f.intent}${when}</span>`);
  }
  el.innerHTML = parts.join('<span class="ft-sep"> · </span>');
}

function stop() {
  clearInterval(timer); timer = 0;
  tape = null;
  if (el) el.hidden = true;
}

// A fight_beat from the server. `inView`: a 3-D view is drawing this fight, so the line stays out of the way.
export function fightTape(msg, { inView = false } = {}) {
  if (!ensureEl()) return;
  hiddenByView = inView;
  if (!msg?.foes?.length) return stop();
  const skew = Date.now() - (msg.now || Date.now());
  tape = {
    you: { ...msg.you, at: (msg.you?.at || 0) + skew },
    foes: msg.foes.map((f) => ({ ...f, at: (f.at || 0) + skew })),
  };
  el.hidden = hiddenByView;
  paint();
  tape.heard = Date.now();
  // a tape nobody's updated in a fight's worth of beats is a fight that ended without telling us (a zone change)
  if (!timer) timer = setInterval(() => { if (!tape || Date.now() - tape.heard > STALE_MS) return stop(); paint(); }, 200);
}

// The fight's over for us (death, a zone change): the line goes.
export function fightTapeHide() { stop(); }
