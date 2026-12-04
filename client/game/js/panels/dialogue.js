import { formatGrams } from '/shared/settings.js';
import { state } from '../state.js';
import { appendMsg, appendHtml } from '../render.js';
import { sendDialogue, sendCmd, sendCmdQuiet, buyFromNpc, buyManyFromNpc, sellToNpc, sellAllToNpc, sendRaw } from '../net.js';
import { noteAct, takeAct, tickCredits, celebrate } from './purchase-moment.js';

let shopState = null; // { msg, mode, sort, sel, qty }
// The zone the open dialogue/shop was started in. A conversation is face-to-face
// on one tile, so leaving it ends the conversation — whether the player walked
// off themselves or was moved (teleport, elevator, voidwalk, arrest, flight).
// Watched here rather than in each mover: every move path the player can observe
// repaints the room with a zone id, so this one check covers all of them.
let dialogueZone = null;

// ── Conversation presentation ────────────────────────────────────────────────
// Three things make the panel read as an interaction rather than a dialog box:
// the speaker's line is TYPED rather than pasted, the options only appear once
// they've finished speaking, and the NPC takes a beat to think before answering.
// All three are timing, not decoration — see the notes on each below.

// Conversation SFX sit under speech and ambience; these fire constantly so they
// have to be felt more than heard.
const DIALOGUE_SFX_GAIN = 0.5;
function dsfx(cue) {
  const def = window.SFXCatalog?.get('dialogue-' + cue);
  if (def) window.AudioEngine?.playSfx(def, DIALOGUE_SFX_GAIN);
}

// Typewriter: characters per second, but capped in total so a long speech doesn't
// hold the player hostage — the rate scales up instead of the wait growing.
const TYPE_CPS = 90;
const TYPE_MAX_MS = 2200;
let typeRaf = null;      // in-flight reveal (cancelled on skip / next node)
let typeFinish = null;   // completes the current reveal immediately

// The NPC "thinks" before replying. Server round-trip latency counts toward this,
// so on a fast local connection this is the whole beat and on a slow one it costs
// nothing extra — the reply just never lands *instantly*, which is what made the
// old panel feel like a form submit.
const THINK_MS = 160;
let thinkingUntil = 0;
let thinkTimer = null;

// Reveal `#dialogue-text` a character at a time. Works over the node's HTML (the
// server sends spans — item grants, coloured names), so it walks the text nodes
// and refills them progressively instead of retyping a string; markup therefore
// never flashes half-written. `onDone` runs on natural completion AND on skip.
function typeOut(el, onDone) {
  cancelType();
  const nodes = [];
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) nodes.push({ node: n, full: n.nodeValue });
  const total = nodes.reduce((n, t) => n + t.full.length, 0);
  for (const t of nodes) t.node.nodeValue = '';
  if (!total) { onDone?.(); return; }

  const durMs = Math.min(TYPE_MAX_MS, (total / TYPE_CPS) * 1000);
  const start = performance.now();
  const finish = () => {
    cancelType();
    for (const t of nodes) t.node.nodeValue = t.full;
    onDone?.();
  };
  typeFinish = finish;
  const step = (now) => {
    const shown = Math.round(total * Math.min(1, (now - start) / durMs));
    let left = shown;
    for (const t of nodes) {
      const take = Math.max(0, Math.min(t.full.length, left));
      if (t.node.nodeValue.length !== take) t.node.nodeValue = t.full.slice(0, take);
      left -= take;
    }
    if (shown >= total) finish();
    else typeRaf = requestAnimationFrame(step);
  };
  typeRaf = requestAnimationFrame(step);
}

function cancelType() {
  if (typeRaf) cancelAnimationFrame(typeRaf);
  typeRaf = null;
  typeFinish = null;
}

// Click or key while a line is still typing lands the rest of it at once, so the
// reveal is never a tax on a player who reads faster than 90cps.
export function skipDialogueTyping() {
  if (typeFinish) { typeFinish(); return true; }
  return false;
}

const SORTS = [
  { key: 'alpha', label: 'A–Z' },
  { key: 'value', label: 'Price' },
  { key: 'weight', label: 'Weight' },
];

function sortItems(list, sort) {
  const sorted = [...list];
  if (sort === 'value') sorted.sort((a, b) => (b.price || 0) - (a.price || 0));
  else if (sort === 'weight') sorted.sort((a, b) => (b.weight || 0) - (a.weight || 0));
  else sorted.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
  return sorted;
}

// Shelf sections. The server decides IF a shelf sections and what the sections
// are (server/engine/classify.js) — it arrives already in section order, and the
// client's whole job is to notice where `group` changes. That's deliberate: the
// axis depends on the stock, and the client doesn't have the tags to work it out.
//
// Sorting stays INSIDE a section. Sorting across them would dissolve the sections
// entirely, which is the obvious way to break this. A flat shelf has no `group` on
// any entry and falls through to a single unlabelled section, so nothing about the
// ungrouped path changed.
function sectionItems(list, sort) {
  const sections = [];
  const byGroup = new Map();
  for (const it of list) {
    const g = it.group || null;
    if (!byGroup.has(g)) { byGroup.set(g, []); sections.push(g); }
    byGroup.get(g).push(it);
  }
  if (sections.length <= 1 && !sections[0]) return [{ group: null, items: sortItems(list, sort) }];
  return sections.map(g => ({ group: g, items: sortItems(byGroup.get(g), sort) }));
}

function formatWeight(g) { return g == null ? '' : formatGrams(g); }

// The credits counter rolls from the old balance to the new one, the way a depot's
// does (purchase-moment.js). `lastShownCredits` is the value currently on screen; a
// null baseline (a fresh shop open) paints statically.
let lastShownCredits = null;

function animateCredits(target) {
  const el = document.querySelector('#dialogue-text .shop-cred b');
  const from = lastShownCredits == null ? target : lastShownCredits;
  lastShownCredits = target;
  tickCredits(el, from, target, (n) => String(Math.round(n)));
}

function formatOptionLabel(raw) {
  const stripped = raw.replace(/^\[gated\]\s*/i, '');
  const wasGated = stripped !== raw;
  return { label: stripped, gated: wasGated };
}

function escHtml(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Server-tagged option destinations (`_kind`, set in server/engine/dialogue.js) →
// the glyph that says where the option goes before you click it.
const OPT_KIND_ICON = {
  hostile: { icon: '⚠', title: 'This one turns violent' },
  shop:   { icon: '🛒', title: 'Opens their shop' },
  quest:  { icon: '❗', title: 'Takes on a job' },
  turnin: { icon: '✅', title: 'Hands in a job' },
  leave:  { icon: '🚪', title: 'Ends the conversation' },
};

function optionIconHtml(opt) {
  // A locked turn-in already wears a padlock (.dialogue-opt-locked::before) — one
  // status glyph per option, so don't stack ✅ on top of 🔒.
  if (opt._turninDisabled) return '';
  const k = OPT_KIND_ICON[opt._kind];
  // An author-assigned glyph (`icon`, set in the VINE play view) wins over the
  // derived one. A hostile option keeps its red styling and its stakes line
  // regardless — the warning is the colour and the hint, not the glyph.
  const icon = opt.icon || k?.icon;
  if (!icon) return '';
  const title = opt.icon ? (k?.title || '') : k.title;
  // aria-hidden, because this glyph is a SECOND telling of the option's own
  // label and TalkBack read all of it: the emoji by name ("shopping trolley"),
  // then the title ("Opens their shop"), then the button text — three
  // announcements for one choice, on every option in every conversation. The
  // glyph is a sighted player's shortcut to where an option goes; the label is
  // how everyone else already knew.
  return `<span class="dialogue-opt-icon" aria-hidden="true"${title ? ` title="${escHtml(title)}"` : ''}>${escHtml(icon)}</span>`;
}

// A reply is held until the NPC's thinking beat has elapsed (see THINK_MS). The
// wait is measured from the click, so server latency is spent inside it.
export function openDialogue(msg) {
  if (thinkTimer) { clearTimeout(thinkTimer); thinkTimer = null; }
  const wait = Math.max(0, thinkingUntil - performance.now());
  if (wait > 0) {
    thinkTimer = setTimeout(() => { thinkTimer = null; renderDialogue(msg); }, wait);
    return;
  }
  renderDialogue(msg);
}

function renderDialogue(msg) {
  const panel = document.getElementById('dialogue-panel');
  const box = document.getElementById('dialogue-box');
  const fresh = !panel.classList.contains('active');
  state.currentNpcId = msg.npcId;
  dialogueZone = state.currentZone;
  shopState = null;
  panel.classList.remove('shop-mode', 'closing');
  box.classList.remove('shop-mode');
  document.getElementById('dialogue-npc-name').textContent = msg.npcName;
  // On the Room Stage the camera comes in on their face (room-talk.js); nothing listening, nothing happens.
  talkTo(msg.npcName);
  // Mood only arrives on the moments it can have changed (arrival, and any line
  // that moved reputation) — so keep the last one through the middle of a tree,
  // and clear it when a NEW conversation opens without one.
  if (msg.mood) box.dataset.mood = msg.mood;
  else if (fresh) delete box.dataset.mood;
  // Somebody you can answer in your own words keeps the box for the whole conversation;
  // only the opening frame says so, so a later node of the same tree inherits it.
  if (msg.parley) parleyNpcId = msg.npcId;
  else if (msg.npcId !== parleyNpcId) parleyNpcId = null;
  parleyBox(!!parleyNpcId);

  const stageEl = document.getElementById('dialogue-stage');
  stageEl.textContent = msg.stage || '';
  stageEl.classList.toggle('on', !!msg.stage);
  const hintEl = document.getElementById('dialogue-hint');
  hintEl.textContent = '';
  hintEl.classList.remove('danger');

  const textEl = document.getElementById('dialogue-text');
  textEl.innerHTML = msg.text;
  voiceQuoted(msg.npcName, textEl.textContent, msg.npcSex);
  const opts = document.getElementById('dialogue-options');
  opts.innerHTML = '';
  // Back to the top for the new set. Clearing innerHTML does not reliably reset a
  // scrolled container, and a leftover offset from the previous node's longer
  // list is what left the first option sliced in half.
  opts.scrollTop = 0;
  // Options are built now but stay veiled (CSS: faded, not clickable) until the
  // speaker has finished — the eye can't jump to the buttons mid-sentence.
  opts.classList.add('veiled');
  stageEl.classList.add('veiled');
  panel.classList.add('active');
  dsfx(fresh ? 'open' : 'line');
  typeOut(textEl, () => {
    opts.classList.remove('veiled');
    stageEl.classList.remove('veiled');
  });
  for (let i = 0; i < (msg.options || []).length; i++) {
    const opt = msg.options[i];
    if (!opt.next && !opt.cmd) continue;
    const rawLabel = opt.text || opt.label || '';
    const { label, gated } = formatOptionLabel(rawLabel);
    const btn = document.createElement('button');
    btn.className = 'dialogue-opt';
    // The server tags an option that starts violence / gets you charged / burns
    // standing; it gets red edging and its own stakes line, so an irreversible
    // choice never looks like every other choice.
    if (opt._kind === 'hostile') btn.classList.add('dialogue-opt-hostile');
    // Stakes footer: hover or keyboard-focus an option and the band under the
    // speech says where it goes, before the click.
    if (opt._hint) bindHint(btn, opt._hint, opt._kind === 'hostile');
    const branch = gated ? '<span class="dialogue-opt-branch">↳</span>' : '';
    const icon = optionIconHtml(opt);
    if (branch || icon) {
      btn.innerHTML = `${branch}${icon}${escHtml(label)}`;
    } else {
      btn.textContent = label;
    }
    // ⚠ A THUMB HAS NO HOVER. The stakes footer only fills on mouseenter or focus, and on a
    // phone the tap that would fill it is the tap that commits, so a hostile or irreversible
    // option went through without its warning ever being on screen. The same line rides inside
    // the option; styles.css shows it only where hover isn't (touch, or the compact layout).
    if (opt._hint) {
      const stakes = document.createElement('span');
      stakes.className = 'dialogue-opt-stakes';
      stakes.textContent = opt._hint;
      btn.appendChild(stakes);
    }
    // A turn-in option for a quest you've accepted but not yet finished: the
    // server marks it disabled rather than hiding it, so you can see the hand-in
    // exists but can't misfire it. Clicking it isn't dead — it drops you into the
    // Tablet Quests screen for that quest so you can read what's still outstanding.
    if (opt._turninDisabled) {
      btn.classList.add('dialogue-opt-locked');
      btn.title = 'Finish this job first, tap to see what\'s left to do.';
      const qid = opt._turninQuestId;
      btn.onclick = () => { closeDialogue(); import('./tablet-os.js').then(m => m.openTabletToQuest(qid)); };
      opts.appendChild(btn);
      continue;
    }
    // A `cmd`-carrying option (e.g. "What's on the board?") jumps straight to
    // another UI (Tablet OS) instead of the next dialogue screen — close this
    // panel and run the command like any other action-link, rather than
    // round-tripping through sendDialogue.
    btn.onclick = opt.cmd
      ? () => { dsfx('opt'); closeDialogue(); sendCmd(opt.cmd, label); }
      : () => { dsfx('opt'); beginThinking(); sendDialogue(state.currentNpcId, opt.next, i); };
    opts.appendChild(btn);
  }
}

// ── Talking in your own words (plugins/parley) ───────────────────────────────
//
// A line typed here goes up as `parley <npcId> <text>`; the answer comes back as a
// `parley_line` and replaces the speech in place, voiced like any other line. The
// options stay where they were: the tree is still there to fall back on.
let parleyNpcId = null;

function parleyBox(show) {
  let form = document.getElementById('dialogue-parley');
  if (!form && !show) return;
  if (!form) {
    form = document.createElement('form');
    form.id = 'dialogue-parley';
    form.autocomplete = 'off';
    form.innerHTML = '<input id="dialogue-parley-input" type="text" maxlength="200" placeholder="Say something…" aria-label="Say something to them"><button type="button" id="dialogue-parley-mic" class="dialogue-opt" aria-pressed="false" title="Speak (tap, then talk)" aria-label="Speak instead of typing" hidden>🎤</button><button type="submit" class="dialogue-opt">Say</button>';
    document.getElementById('dialogue-box').appendChild(form);
    const input = form.querySelector('input');
    parleyMic(form, input);
    // The Room Stage and the smartbar listen for keys on the document; a line being
    // typed here is nobody else's. Escape still leaves the conversation.
    input.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text || !parleyNpcId) return;
      input.value = '';
      dsfx('opt');
      beginThinking();
      sendCmdQuiet(`parley ${parleyNpcId} ${text}`);
    });
  }
  form.hidden = !show;
  if (!show) parleyMicStop();
}

// Speaking instead of typing. This is the browser's own recognizer (Chrome, Edge,
// Safari on desktop and phone), started only by a tap, so it needs no setting: the
// button shows wherever the browser can listen. What you said goes up as heard,
// with none of js/dictation.js's command repairs, because it's talk, not a verb.
// The partial words show in the box as you speak; the final line is sent.
const SR = typeof window !== 'undefined' ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
let micRecog = null, micOn = false;

function parleyMicStop() {
  if (micOn && micRecog) { try { micRecog.stop(); } catch { /* already stopped */ } }
}

function parleyMic(form, input) {
  const btn = form.querySelector('#dialogue-parley-mic');
  if (!SR || !btn) return;
  btn.hidden = false;
  const setOn = (on) => { micOn = on; btn.classList.toggle('listening', on); btn.setAttribute('aria-pressed', on ? 'true' : 'false'); btn.title = on ? 'Listening: tap to stop' : 'Speak (tap, then talk)'; };
  btn.addEventListener('click', (e) => {
    e.preventDefault();
    if (micOn) { parleyMicStop(); return; }
    if (!micRecog) {
      micRecog = new SR();
      micRecog.continuous = false;
      micRecog.interimResults = true;
      micRecog.maxAlternatives = 1;
      try { micRecog.lang = navigator.language || 'en-GB'; } catch { /* default */ }
      micRecog.addEventListener('result', (ev) => {
        let interim = '', final = '';
        for (let i = ev.resultIndex; i < ev.results.length; i++) {
          const r = ev.results[i];
          if (r.isFinal) final += r[0].transcript; else interim += r[0].transcript;
        }
        if (!final) { input.value = interim; return; }
        input.value = final.trim();
        if (input.value) form.requestSubmit();
      });
      micRecog.addEventListener('error', (ev) => {
        const why = {
          'not-allowed': 'Microphone blocked. Allow microphone access for this site in your browser settings, then try again.',
          'service-not-allowed': "Speech recognition isn't available in this browser session.",
          'no-speech': "Didn't hear anything.",
          'audio-capture': 'No microphone found.',
          network: "Speech recognition couldn't reach its network service.",
        }[ev.error];
        if (why) appendMsg(why, 'system');
        setOn(false);
      });
      micRecog.addEventListener('end', () => setOn(false));
    }
    try { micRecog.start(); setOn(true); } catch { setOn(true); }
  });
}

export function showParleyLine(msg) {
  const panel = document.getElementById('dialogue-panel');
  const open = panel.classList.contains('active') && !panel.classList.contains('shop-mode') && state.currentNpcId === msg.npcId;
  const said = msg.say ? `${msg.npcName} says, "${msg.say}"` : '';
  // Into the log as well, so the conversation can be read back.
  if (msg.stage) appendMsg(msg.stage, 'zone_event');
  if (said) appendMsg(said, 'say');
  if (!open) {
    if (msg.say) import('./npc-bubbles.js').then((m) => m.voiceLine(msg.npcName, msg.say, state.player?.displayRung, msg.npcSex)).catch(() => {});
    return;
  }
  const wait = Math.max(0, thinkingUntil - performance.now());
  if (thinkTimer) clearTimeout(thinkTimer);
  thinkTimer = setTimeout(() => {
    thinkTimer = null;
    const box = document.getElementById('dialogue-box');
    if (msg.mood) box.dataset.mood = msg.mood;
    const stageEl = document.getElementById('dialogue-stage');
    stageEl.textContent = msg.stage || '';
    stageEl.classList.toggle('on', !!msg.stage);
    const textEl = document.getElementById('dialogue-text');
    textEl.textContent = msg.say ? `"${msg.say}"` : '';
    if (msg.say) import('./npc-bubbles.js').then((m) => m.voiceLine(msg.npcName, msg.say, state.player?.displayRung, msg.npcSex)).catch(() => {});
    dsfx('line');
    typeOut(textEl, () => {
      document.getElementById('dialogue-options').classList.remove('veiled');
      stageEl.classList.remove('veiled');
      if (msg.ended) parleyBox(false);
      else document.getElementById('dialogue-parley-input')?.focus();
    });
  }, wait);
}

// Start the NPC's thinking beat and show it: the speech goes to an ellipsis so the
// panel visibly waits on them, rather than sitting on the line they already said.
function beginThinking() {
  cancelType();
  thinkingUntil = performance.now() + THINK_MS;
  const textEl = document.getElementById('dialogue-text');
  textEl.innerHTML = '<span class="dialogue-thinking">…</span>';
  document.getElementById('dialogue-options').classList.add('veiled');
  const hintEl = document.getElementById('dialogue-hint');
  hintEl.textContent = '';
  hintEl.classList.remove('danger');
}

function bindHint(btn, hint, danger) {
  const set = (t) => {
    const el = document.getElementById('dialogue-hint');
    el.textContent = t;
    el.classList.toggle('danger', !!t && !!danger);
  };
  btn.addEventListener('mouseenter', () => set(hint));
  btn.addEventListener('focus', () => set(hint));
  btn.addEventListener('mouseleave', () => set(''));
  btn.addEventListener('blur', () => set(''));
}

// Who the conversation is with, for whoever draws the room (room-talk.js); null when it's over or turned into a shop.
function talkTo(name) {
  window.dispatchEvent(new CustomEvent('npc:talk', { detail: { name: name || null } }));
}

// Only the words in quotes are spoken; the narration around them is left to read, at about
// 16 characters a second, before the next quoted part starts. A new node or closing cuts it off.
const READ_S = 0.06, READ_MIN_S = 0.5;
let voiceRun = 0;
function voiceQuoted(name, text, sex) {
  const run = ++voiceRun;
  const parts = [];
  const re = /["“]([^"“”]+)["”]/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    const lead = text.slice(at, m.index).trim();
    if (lead) parts.push({ read: lead });
    if (m[1].trim()) parts.push({ say: m[1].trim() });
    at = re.lastIndex;
  }
  if (!parts.some((p) => p.say)) return;
  import('./npc-bubbles.js').then((mod) => {
    const step = (i) => {
      if (run !== voiceRun || i >= parts.length) return;
      const p = parts[i];
      const s = p.say
        ? (mod.voiceLine(name, p.say, state.player?.displayRung, sex) || 0) + 0.25
        : Math.max(READ_MIN_S, p.read.length * READ_S);
      setTimeout(() => step(i + 1), s * 1000);
    };
    step(0);
  }).catch(() => {});
}

export function closeDialogue() {
  voiceRun++;
  talkTo(null);
  parleyNpcId = null;
  parleyBox(false);
  cancelType();
  if (thinkTimer) { clearTimeout(thinkTimer); thinkTimer = null; }
  thinkingUntil = 0;
  const panel = document.getElementById('dialogue-panel');
  // Exit animation: the box eases out on `.closing`, then the panel goes away.
  // Everything else tears down now, so a re-open mid-animation is still correct.
  if (panel.classList.contains('active')) {
    dsfx('close');
    panel.classList.add('closing');
    setTimeout(() => {
      if (panel.classList.contains('closing')) panel.classList.remove('active', 'closing', 'shop-mode');
    }, 150);
  }
  document.getElementById('dialogue-box').classList.remove('shop-mode');
  if (shopState) sendRaw({ type: 'shop_close' });
  lastShownCredits = null;
  state.currentNpcId = null;
  shopState = null;
  dialogueZone = null;
}

// Called from the dispatch `look`/`move` handlers with the zone the client is
// now standing in. A different tile than the one the conversation started on
// closes the panel (the server has already dropped any shop session on its side).
export function notifyZoneChanged(zone) {
  if (!zone || !dialogueZone || zone === dialogueZone) return;
  if (!state.currentNpcId) return;
  closeDialogue();
  appendMsg('The conversation ends as you leave.', 'system');
}

// A stable per-row key: stock rows key on item_id, sellable rows on inventory_id.
function shopUid(it) {
  return it.inventory_id != null ? `v${it.inventory_id}` : `i${it.item_id}`;
}

// Max quantity for the stepper: on Sell, the held stack; on Buy, what the player
// can afford (non-stackable items cap at 1 — the server enforces this too).
function shopMaxQty(it, mode, credits) {
  if (mode === 'sell') return it.quantity || 1;
  if (it.stackable === false) return 1;
  if (!it.price) return 1;
  return Math.max(1, Math.min(99, Math.floor(credits / it.price)));
}

// Entry point: called on every `dialogue_shop` message (fresh open + post-buy/sell
// refresh). Tab, sort, and selection persist across the round-trip; quantity
// resets to 1 after any server refresh. All tab/sort/selection/stepper changes
// re-render locally from the same message — only buy/sell/back hit the server.
export function openShop(msg) {
  talkTo(null);
  state.currentNpcId = msg.npcId;
  dialogueZone = state.currentZone;
  const mode = msg.sellResult ? 'sell' : msg.buyResult ? 'buy' : (shopState?.mode || 'buy');
  const sort = shopState?.sort || 'alpha';
  // A fresh entry (no buy/sell result) paints credits statically; a transaction
  // refresh keeps the prior baseline so the counter rolls to the new balance.
  if (!msg.buyResult && !msg.sellResult) lastShownCredits = null;
  // A REFUSAL MUST SURVIVE THE PANEL. The quip band only ever shows the latest
  // line, and it is one line for a whole shelf-clearing purchase — so a refusal
  // can be pushed off by the next frame, and a shop that turned you down flat
  // reads as a button that did nothing. The log is the record: every refusal
  // lands in #output, and it is also the only place a log-rung player sees it.
  //
  // WHICH lines those are is the SERVER's call (`shopLog`), not a guess made
  // here by splitting the receipt — a multi-buy answers with a bought-N line
  // and its refusals in one string, and the client has no business deciding
  // which half is which.
  const resultText = msg.buyResult || msg.sellResult || null;
  for (const line of (msg.shopLog || [])) {
    // Named only when the line doesn't already name them — half the refusals are
    // written as the vendor doing something ("Rusty puts it back"), and the other
    // half are bare ("That item isn't on the shelf right now."). The bare ones
    // need the name once they're out of the panel and in a busy log.
    const named = msg.npcName && line.includes(msg.npcName);
    appendHtml(named ? line : `${msg.npcName}: ${line}`, 'error');
  }
  if (msg.shopLog?.length) dsfx('refuse');
  // Only a fresh server frame shakes the band — a local re-render (sort, tab)
  // must not replay the animation on a refusal the player has already read.
  shopState = { msg, mode, sort, sel: shopState?.sel ?? null, qty: 1, freshResult: !!resultText };
  // The shop is a dense terminal, not a conversation: no typewriter, no veil, no
  // stage direction. Clear anything the dialogue side left behind.
  cancelType();
  document.getElementById('dialogue-options').classList.remove('veiled');
  document.getElementById('dialogue-stage').classList.remove('on', 'veiled');
  document.getElementById('dialogue-hint').textContent = '';
  document.getElementById('dialogue-npc-name').textContent = msg.npcName;
  document.getElementById('dialogue-panel').classList.remove('closing');
  document.getElementById('dialogue-panel').classList.add('active', 'shop-mode');
  document.getElementById('dialogue-box').classList.add('shop-mode');
  const before = lastShownCredits;
  renderShop();
  // THE PURCHASE MOMENT. A buy frame that came back with fewer credits is a
  // purchase, even a take-listed run that was partly refused: something was bought.
  // Over the box, not the shelf, because the shelf is re-drawn on every click and
  // would take the stamp with it.
  const after = msg.credits ?? 0;
  if (msg.buyResult && before != null && after < before) {
    celebrate(document.getElementById('dialogue-box'), { amount: before - after, label: takeAct() });
  }
}

function renderShop() {
  if (!shopState) return;
  const { msg, mode, sort } = shopState;
  const credits = msg.credits ?? 0;
  const sections = sectionItems(mode === 'sell' ? (msg.inventory || []) : (msg.stock || []), sort);
  const list = sections.flatMap(s => s.items);

  // Drop a stale selection (e.g. the last of a stack was just sold).
  if (shopState.sel && !list.some(it => shopUid(it) === shopState.sel)) shopState.sel = null;
  const selItem = list.find(it => shopUid(it) === shopState.sel) || null;
  const maxQ = selItem ? shopMaxQty(selItem, mode, credits) : 1;
  shopState.qty = Math.max(1, Math.min(maxQ, shopState.qty));
  const qty = shopState.qty;

  const bar = `<div class="shop-bar">`
    + `<div class="shop-modes">`
    + `<button data-mode="buy" class="${mode === 'buy' ? 'on' : ''}">Buy</button>`
    + `<button data-mode="sell" class="${mode === 'sell' ? 'on' : ''}">Sell</button>`
    + `</div>`
    + `<div class="shop-bar-right">`
    + `<div class="shop-sort"><span>Sort</span>`
    + SORTS.map(s => `<button data-sort="${s.key}" class="${sort === s.key ? 'on' : ''}">${s.label}</button>`).join('')
    + `</div>`
    + `<div class="shop-cred">Credits <b>${credits}</b>₵</div>`
    + `</div></div>`;

  const renderRow = (it) => {
    const uid = shopUid(it);
    const unaff = mode === 'buy' && it.price > credits;
    const qtyTxt = it.quantity > 1 ? ` ×${it.quantity}` : '';
    // `wanted` is set by the shop.stock hook: this is on your shopping list and
    // you haven't got it yet. Marked in the gutter rather than recoloured, so a
    // shelf of forty things reads as a list with three picked out of it. It stays
    // orthogonal to sections — a wanted item is marked wherever it lands, and
    // never collected into a "Wanted" section of its own.
    return `<div class="shop-row${shopState.sel === uid ? ' sel' : ''}${it.wanted ? ' shop-wanted' : ''}" data-uid="${uid}">`
      + `<span class="nm">${it.wanted ? '<span class="shop-mark" title="on your shopping list">▸</span>' : ''}${it.name}${qtyTxt} <span class="wg">(${formatWeight(it.weight)})</span></span>`
      + `<span class="pr${unaff ? ' noafford' : ''}">${it.price}₵</span></div>`;
  };
  // A shelf that has anything picked out of it offers to buy the picked things
  // in one click. Deliberately one of each and nothing else: the mark means "you
  // haven't got it", so a second of the same thing isn't what the list asked for.
  // Unaffordable rows are left out of the button's count rather than queued to
  // fail — the shelf offers what it can actually sell you right now.
  const affordable = (items) => {
    if (mode !== 'buy') return [];
    let spent = 0;
    return items.filter(it => {
      if (!it.wanted) return false;
      if (spent + (it.price || 0) > credits) return false;
      spent += it.price || 0;
      return true;
    });
  };
  const wantedIn = (s) => affordable(s.items);
  const sectionHead = (s, i) => {
    const want = wantedIn(s);
    s.buyable = want;                    // what the button will actually purchase
    if (!s.group && !want.length) return '';
    const cost = want.reduce((n, it) => n + (it.price || 0), 0);
    const btn = want.length
      ? `<button class="shop-takeall" data-sec="${i}" title="buy one of each shopping-list item on this shelf">`
        + `▸ take ${want.length} listed: ${cost}₵</button>`
      : '';
    return `<div class="shop-section${want.length ? ' has-wanted' : ''}">`
      + `<span>${s.group || ''}</span>${btn}</div>`;
  };
  shopState.sections = sections;
  // THE WHOLE SHOP, AT THE TOP — the same button the container panel puts above
  // its shelves, for the same reason: sections are how a list reads, not how a
  // shopping trip works. You came for what's on the list, wherever on the floor
  // it is. It's also the only button a shop that doesn't section ever gets.
  // Its budget is spent across the WHOLE floor rather than per shelf, so the
  // count it advertises is the count it can actually buy.
  const buyAll = affordable(list);
  shopState.buyAll = buyAll;
  const topBtn = buyAll.length
    ? `<div class="shop-section has-wanted bare shop-takeall-top"><span></span>`
      + `<button class="shop-takeall" data-sec="all" title="Buy one of each shopping-list item this vendor stocks, every shelf">`
      + `▸ take everything listed (${buyAll.length}): ${buyAll.reduce((n, it) => n + (it.price || 0), 0)}₵</button></div>`
    : '';
  const rows = list.length
    ? topBtn + sections.map((s, i) => sectionHead(s, i) + s.items.map(renderRow).join('')).join('')
    : `<div class="shop-empty">${mode === 'sell' ? 'Nothing to sell.' : 'Nothing in stock.'}</div>`;

  let card;
  if (!selItem) {
    card = `<div class="shop-card-empty">── no item selected ──<br><br>pick a line to open its record</div>`;
  } else {
    const stats = (selItem.stats || []).map(s =>
      `<div class="shop-statline"><span>${s.k}</span><b class="${s.c ? 'stat-' + s.c : ''}">${s.v}</b></div>`).join('');
    card = `<div class="shop-card-inner">`
      + `<div class="shop-card-name">${selItem.name}</div>`
      + `<div class="shop-card-cat">${selItem.category || ''}</div><hr>`
      + `<div class="shop-card-desc">${selItem.description || ''}</div>`
      + (stats ? `<div class="shop-stats">${stats}</div>` : '')
      + `<div class="shop-card-meta">`
      + `<span>unit ${mode === 'buy' ? 'price' : 'value'}</span><b>${selItem.price}₵</b>`
      + `<span>weight (each)</span><b>${formatWeight(selItem.weight)}</b>`
      + (mode === 'sell' ? `<span>in pack</span><b>${selItem.quantity}</b>` : '')
      + (mode === 'buy' && selItem.discounted ? `<span>rep discount</span><b class="stat-good">applied</b>` : '')
      + `</div></div>`;
  }

  // ── THE ACTION BAR ── one row along the bottom holding everything you can DO.
  //
  // Two things moved into it, and both were costing the panel a whole band of
  // height each. The STEPPER was inside the examine card, which made the card
  // taller than the pane it lives in on anything but a big window — it spilled
  // out over the footer, which is what the screenshot of a squashed shop always
  // showed. It belongs beside the total anyway: the card says what a thing IS,
  // the bar is where you trade for it. And BACK/LEAVE were a second full-width
  // button row under the footer, for two controls that need a corner.
  const nav = `<div class="shop-nav">`
    + `<button class="shop-back" title="back to the conversation">← Back</button>`
    + `<button class="shop-leave" title="close the shop">Leave</button></div>`;
  let act = '';
  if (selItem) {
    const total = selItem.price * qty;
    const aff = mode === 'sell' || total <= credits;
    act = `<div class="shop-qty">`
      + `<button data-step="-1" aria-label="one fewer" ${qty <= 1 ? 'disabled' : ''}>−</button><span>${qty}</span>`
      + `<button data-step="1" aria-label="one more" ${qty >= maxQ ? 'disabled' : ''}>+</button></div>`
      + `<button class="shop-max" ${maxQ <= 1 ? 'disabled' : ''}>Max ${maxQ}</button>`
      + `<div class="shop-total">${mode === 'buy' ? 'cost' : 'you receive'} <b>${total}₵</b>`
      + `${mode === 'buy' && !aff ? ' <span class="noafford">insufficient</span>' : ''}</div>`
      + `<button class="shop-exec" ${aff ? '' : 'disabled'}>${mode === 'buy' ? 'Purchase' : 'Sell'} ×${qty}</button>`;
  } else if (mode === 'sell' && list.length) {
    const totalQty = list.reduce((n, it) => n + (it.quantity || 1), 0);
    const totalValue = list.reduce((n, it) => n + (it.price || 0) * (it.quantity || 1), 0);
    act = `<button class="shop-sellall">Sell all (${totalQty} item${totalQty === 1 ? '' : 's'}): ${totalValue}₵</button>`;
  }
  const foot = `<div class="shop-foot">${nav}<div class="shop-act">${act}</div></div>`;

  // The vendor quip band. It used to hold a reserved 2.6em of height on every
  // frame so the panes could not jump under it — which spent that height on the
  // ~99% of frames that have nothing to say. It collapses when empty instead:
  // the only thing that fills it is a server refresh, and a refresh has already
  // rebuilt the list, the card and the credits, so there is no steady state for
  // it to disturb.
  const resultText = mode === 'sell' ? msg.sellResult : msg.buyResult;
  const resultOk = mode === 'sell' ? msg.sellSuccess : msg.buySuccess;
  // A refusal is a wall, not a status line: it gets the box, the ✕ and the knock.
  // A success stays quiet — the credits counter already rolled and the item is in
  // the pack, so the only thing that needs to shout is the thing that DIDN'T
  // happen. (Class-based rather than the old inline colour so the band can carry
  // a border and an animation at all.)
  const kind = !resultText ? '' : (resultOk ? ' good' : ' bad');
  const shake = resultText && !resultOk && shopState.freshResult ? ' knock' : '';
  const mark = !resultText ? '' : `<b class="shop-result-mark">${resultOk ? '✓' : '✕'}</b>`;
  const resultBanner = `<div class="shop-result${kind}${shake}">${mark}${resultText || ''}</div>`;
  shopState.freshResult = false;

  document.getElementById('dialogue-text').innerHTML =
    `<div class="shop2">${bar}${resultBanner}`
    + `<div class="shop-2pane"><div class="shop-list">${rows}</div><div class="shop-card">${card}</div></div>`
    + foot + `</div>`;

  // Back and Leave are in the action bar now, so the panel's option column has
  // nothing in it while a shop is open — and is display:none in shop mode, so it
  // costs no height either. Cleared rather than left alone: whatever the last
  // conversation put there must not survive into the shelf.
  document.getElementById('dialogue-options').innerHTML = '';

  animateCredits(credits);
  wireShopEvents();
}

function wireShopEvents() {
  const { msg, mode, sort } = shopState;
  const root = document.getElementById('dialogue-text');
  const currentList = () => sortItems(mode === 'sell' ? (msg.inventory || []) : (msg.stock || []), sort);
  const selected = () => currentList().find(it => shopUid(it) === shopState.sel);

  root.querySelectorAll('.shop-modes > button').forEach(b => b.onclick = () => {
    shopState.mode = b.dataset.mode; shopState.sel = null; shopState.qty = 1; renderShop();
  });
  root.querySelectorAll('.shop-sort button').forEach(b => b.onclick = () => {
    shopState.sort = b.dataset.sort; renderShop();
  });
  root.querySelectorAll('.shop-row').forEach(r => r.onclick = () => {
    shopState.sel = r.dataset.uid; shopState.qty = 1; renderShop();
  });
  root.querySelectorAll('.shop-qty button').forEach(b => b.onclick = () => {
    shopState.qty += Number(b.dataset.step); renderShop();
  });
  const maxBtn = root.querySelector('.shop-max');
  if (maxBtn) maxBtn.onclick = () => {
    const it = selected();
    if (it) { shopState.qty = shopMaxQty(it, mode, msg.credits ?? 0); renderShop(); }
  };
  const exec = root.querySelector('.shop-exec');
  if (exec) exec.onclick = () => {
    const it = selected();
    if (!it) return;
    if (mode === 'buy') {
      noteAct(shopState.qty > 1 ? `${it.name} ×${shopState.qty}` : it.name);
      buyFromNpc(msg.npcId, it.item_id, shopState.qty);
    } else sellToNpc(msg.npcId, it.inventory_id, shopState.qty);
  };
  root.querySelectorAll('.shop-takeall').forEach(b => b.onclick = (e) => {
    e.stopPropagation();                       // the header isn't a row; don't select anything
    const want = b.dataset.sec === 'all'
      ? (shopState.buyAll || [])
      : ((shopState.sections || [])[Number(b.dataset.sec)] || {}).buyable;
    if (!want || !want.length) return;
    b.disabled = true;                         // the refresh re-renders; this only guards a double-click
    noteAct(want.length === 1 ? want[0].name : `${want.length} items`);
    // ONE frame, not one per item. N separate buys raced each other's panel
    // refreshes and the last one to land won, which is not the newest state —
    // see handleBuyManyFromNpc. The server buys them in order and answers once.
    buyManyFromNpc(msg.npcId, want.map(it => it.item_id));
  });
  const sellAll = root.querySelector('.shop-sellall');
  if (sellAll) sellAll.onclick = () => sellAllToNpc(msg.npcId);
  const back = root.querySelector('.shop-back');
  if (back) back.onclick = () => sendDialogue(msg.npcId, 'root');
  const leave = root.querySelector('.shop-leave');
  if (leave) leave.onclick = () => closeDialogue();
}

export function initDialogue() {
  document.getElementById('dialogue-close').addEventListener('click', closeDialogue);
  document.getElementById('dialogue-panel').addEventListener('click', (e) => {
    if (e.target === document.getElementById('dialogue-panel')) { closeDialogue(); return; }
    // Click anywhere in the speech while it's typing = land the rest now.
    if (e.target.closest('#dialogue-text')) skipDialogueTyping();
  });
  // Keyboard: Escape leaves, anything else lands a line that's still typing. Never
  // swallows the key — the command bar keeps working with a conversation open.
  document.addEventListener('keydown', (e) => {
    const panel = document.getElementById('dialogue-panel');
    if (!panel.classList.contains('active') || panel.classList.contains('shop-mode')) return;
    if (e.key === 'Escape') closeDialogue();
    else skipDialogueTyping();
  });
  document.querySelectorAll('#dialogue-panel .dialogue-opt').forEach(btn => {
    if (btn.textContent.trim().includes('Leave')) btn.addEventListener('click', closeDialogue);
  });
}
