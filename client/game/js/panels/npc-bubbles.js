// What NPCs say, in chat bubbles along the bottom of the screen and out loud in a voice of their own
// (docs/proposals/room-stage.md, "People at home").
//
// It reads the `.speech-line` the server already sends, so every way an NPC talks comes through here
// with no change to the sender, and the log keeps its copy. The voice is ORACLE's, rolled from the
// name (`voiceFromName`), and content:lint keeps names unique, so a voice is one person's and stays
// theirs. Lines queue on the `npc` channel, so two people talking take turns.
//
// ⚠ THE LOG IS THE ONE LIVE REGION (systems-display-mode.md), so the bubbles are aria-hidden, and the
// `log` rung gets neither bubble nor voice.

import { loadCss } from '../../../shared/dom.js';
import { voiceDelivery, effortFromLine } from '../../../shared/delivery.js';

const CSS = await loadCss(new URL('./npc-bubbles.css', import.meta.url));
const MOST = 3, MIN_S = 3.2, PER_CHAR_S = 0.055;

const hashOf = (s) => { let h = 2166136261; for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };

let host = null;
function hostEl() {
  if (host?.isConnected) return host;
  if (!document.getElementById('npc-bubbles-css')) {
    const s = document.createElement('style');
    s.id = 'npc-bubbles-css'; s.textContent = CSS;
    document.head.appendChild(s);
  }
  host = document.createElement('div');
  host.id = 'npc-bubbles';
  host.setAttribute('aria-hidden', 'true');
  document.body.appendChild(host);
  return host;
}

// Above the command line when it's on screen, and clear of the Stage's tip when that's up.
function lift(el) {
  const input = document.getElementById('input-area')?.getBoundingClientRect();
  const stage = document.getElementById('room-stage');
  el.style.bottom = (stage ? 44 : input?.height ? Math.max(12, innerHeight - input.top + 8) : 12) + 'px';
}

function bubble(name, text, seconds) {
  const el = hostEl();
  lift(el);
  while (el.children.length >= MOST) el.firstChild.remove();
  const b = document.createElement('div');
  b.className = name ? 'npc-bubble' : 'npc-bubble npc-scene';
  if (name) {
    b.style.setProperty('--who', `hsl(${hashOf(name) % 360} 70% 72%)`);
    const n = document.createElement('b');
    n.textContent = name;
    b.append(n);
  }
  const t = document.createElement('span');
  t.textContent = text;
  b.append(t);
  el.append(b);
  setTimeout(() => { b.classList.add('out'); setTimeout(() => b.remove(), 300); }, seconds * 1000);
}

// A line off the set on the wall (room-tv.js): the picture is a few feet away and too small to read, so
// what's said on it goes along the bottom with the room's own. The TV has already voiced it.
export function tvLine(name, text) {
  const t = String(text || '').trim();
  if (t) bubble(name, t, Math.max(MIN_S, t.length * PER_CHAR_S));
}

// A line a view took to show over the speaker's head (`over`), whose speaker then left the screen before it
// was drawn: it goes along the bottom for the time it has left, or it was never shown at all.
export function subtitleLine(name, text, seconds) {
  const t = String(text || '').trim();
  if (t && seconds > 0.3) bubble(name, t, Math.max(1.2, seconds));
}

// A third of the city talks RP, off the same name, so the accent is theirs too.
// The voice's own timing goes out with the line, so a figure on the Stage can move its mouth to it.
// ⚠ WHERE THEY ARE. `npc:place` asks whoever draws the room where the speaker's mouth is; the Stage fills
// `place` ({ position, ref, rolloff } on its floor plan) if it has them, and the voice comes from there.
// Nobody answering leaves it in the middle, as it always was. The line's handle goes out on `npc:voice`
// (`voice.move`), so the Stage can keep it on them as they walk.
// WHO THEY ARE. A voice is placed on the spectrum by the speaker's sex (AudioEngine's
// VOICE_SPECTRUM), so a woman isn't voiced as a man on her name's coin flip. A conversation
// says it (`npcSex` on the dialogue message), the Stage answers `npc:place` with it, a line in the log carries
// it (`data-sex`, server/engine/speaker.js), and any of them is remembered by name. Unknown, the name decides.
const SEX = new Map();
// who's still saying something, by name: when their line ends (ms). Talk waits on it (speakingNow).
const SPEAKING = new Map();
const speakingTill = (name, ms) => { if (name) SPEAKING.set(name, Math.max(SPEAKING.get(name) || 0, performance.now() + ms)); };
// Whether somebody is still saying a line to you. F's Talk doesn't open a conversation over them: you wait.
// `name` may be the whole name or its first word, as the Stage's card has it.
export function speakingNow(name) {
  const now = performance.now(), want = String(name || '').toLowerCase();
  if (!want) return false;
  for (const [who, t] of SPEAKING) {
    if (t <= now) { SPEAKING.delete(who); continue; }
    const w = who.toLowerCase();
    if (w === want || w.split(/\s+/)[0] === want) return true;
  }
  return false;
}
const knowSex = (name, sex) => {
  if (!name || !sex) return;
  SEX.delete(name); SEX.set(name, sex);
  if (SEX.size > 400) SEX.delete(SEX.keys().next().value);
};
// `effort`: -1 a whisper to 2 a yell (client/shared/delivery.js), from the verb and the line.
// `mood`: the one the server said the line in ({ m, i }, server/engine/npc-speech.js); without it, the face's.
// `to`: who it's said to, 'you' or a name ("Rusty says to Marta, ..."), so the room can have them look at each other.
// (`accent` goes out with the line too: unvoiced, the mouth reads the phonemes that accent would say, lip-sync.js)
const say = (name, text, queue, effort = 0, mood = null, to = null) => {
  const ask = { name, place: null, sex: null, mood: null, accent: null };
  window.dispatchEvent(new CustomEvent('npc:place', { detail: ask }));
  knowSex(name, ask.sex);
  const sex = SEX.get(name), accent = ask.accent || (hashOf(name) % 3 === 0 ? 'rp' : undefined);
  const trace = [], res = window.AudioEngine?.speak?.(text, { channel: 'npc', seed: name, queue, trace, accent, ...(sex ? { sex } : {}), ...(ask.place || {}), ...((dv) => dv ? { delivery: dv } : {})(voiceDelivery({ effort, mood: (mood || ask.mood)?.m, i: (mood || ask.mood)?.i ?? 0.8 })) });
  window.dispatchEvent(new CustomEvent('npc:voice', { detail: { name, text, trace: res ? trace : null, effort, ...(to ? { to } : {}), ...(accent ? { accent } : {}), delay: res ? res.delay : 0, duration: res ? res.duration : 0, voice: res?.move ? res : null } }));
  return res;
};

// A line voiced and nothing else: no bubble, no subtitle. A cutscene (room-scene.js) captions its own lines, and the
// mouth still moves to it, since `npc:voice` goes out as for any line. `sex` as voiceLine takes it.
// `mood` ({ m, i }) is how it's said, the voice's (delivery.js VOICE_MOODS).
export function sayAloud(name, text, sex = null, mood = null) {
  knowSex(name, sex);
  const t = String(text || '').trim();
  if (!name || !t) return null;
  const res = say(name, t, false, effortFromLine(t, null), mood);
  speakingTill(name, (res ? res.delay + res.duration : t.length * PER_CHAR_S) * 1000);
  return res;
}

// One line off the wire. Speech gets a bubble and a voice; anything else only reaches here with the
// Stage up, and gets a bubble with no name on it.
export function heard(html, rung) {
  if (rung === 'log') return;
  const doc = new DOMParser().parseFromString(html, 'text/html'), line = doc.querySelector('.speech-line');
  if (!line) {
    const text = doc.body.textContent.trim();
    if (text) bubble('', text, Math.max(MIN_S, text.length * PER_CHAR_S));
    // the Stage acts it out on whoever's name it starts with (client/shared/npc-acts.js)
    if (text) window.dispatchEvent(new CustomEvent('npc:line', { detail: { text } }));
    return;
  }
  // a yell carries from next door, and may be a player's
  if (line.matches('.yell, .distant')) return;
  // ("X says to you, ...": the ' to whoever' is skipped, or the name read as "X says to" and no named voice matched it)
  // (kept as `to`, who it's said to, so the speaker looks at them)
  const said = /^(.+?) (\w+)(?: to ([^,"]+))?, "([\s\S]*)"$/.exec(line.textContent.trim());
  const m = said ? [said[0], said[1], said[4]] : /^([^:"]+): ([\s\S]+)$/.exec(line.textContent.trim()), to = said?.[3]?.trim() || null;
  if (!m || /^you$/i.test(m[1])) return;
  const [, name, text] = m, verb = said ? said[2] : '';
  knowSex(name, line.dataset.sex);
  const kind = /^(yell|shout|scream|bellow|roar)s$/i.test(verb) ? 'yell' : /^whispers$/i.test(verb) ? 'whisper' : /^(mutter|murmur)s$/i.test(verb) ? 'quiet' : null;
  // the line's own mood and effort, when the server sent them (npc-speech.js); the verb still wins
  const dm = /^([a-z]+):([\d.]+)$/.exec(line.dataset.mood || ''), de = line.dataset.effort;
  const res = say(name, text, true, de != null && !kind ? +de : effortFromLine(text, kind), dm ? { m: dm[1], i: +dm[2] } : null, to);
  const seconds = Math.max(MIN_S, text.length * PER_CHAR_S, res ? res.delay + res.duration + 0.6 : 0);
  // the Stage sets `over` when it's showing the line over the speaker's head
  const wait = res ? res.delay : 0;
  const detail = { name, text, ms: Math.max(seconds - 0.6 - wait, res ? res.duration : 0) * 1000, over: false };
  speakingTill(name, wait * 1000 + detail.ms);
  // the words go up when the voice is heard, not when it's queued
  whenVoiced(wait, () => {
    window.dispatchEvent(new CustomEvent('npc:speaking', { detail }));
    if (!detail.over) bubble(name, text, seconds - wait);
  });
}

// Your own line. A view that shows you from outside (third person) takes it over your head and sets `over`;
// in first person it goes along the bottom as a subtitle. Never voiced: you said it.
// It's voiced too, in your own voice (seeded off your name, as anybody's is), from the middle: you're the ear.
// `sex` is the body you chose (players.biological_sex), so the voice is a man's or a woman's to match. `verb` is the echo's ("say", "yell"), for how hard it's said.
export function selfSaid(text, rung, name = null, verb = '', sex = null) {
  const t = String(text || '').trim();
  if (rung === 'log' || !t) return;
  const kind = /^(yell|shout|scream|bellow|roar)$/i.test(verb) ? 'yell' : /^whisper$/i.test(verb) ? 'whisper' : /^(mutter|murmur)$/i.test(verb) ? 'quiet' : null;
  // (a yell's echo is in capitals; the voice reads it as words, and the verb gives it the force)
  const res = name ? window.AudioEngine?.speak?.(kind === 'yell' ? t.toLowerCase() : t, { channel: 'npc', seed: name, queue: true, accent: hashOf(name) % 3 === 0 ? 'rp' : undefined, ...(sex ? { sex } : {}), ...((dv) => dv ? { delivery: dv } : {})(voiceDelivery({ effort: effortFromLine(t, kind), i: 0.8 })) }) : null;
  const wait = res ? res.delay : 0;
  const seconds = Math.max(MIN_S, t.length * PER_CHAR_S, res ? res.duration + 0.6 : 0);
  const detail = { text: t, ms: seconds * 1000, over: false };
  whenVoiced(wait, () => {
    window.dispatchEvent(new CustomEvent('self:speaking', { detail }));
    if (!detail.over) bubble('You', t, seconds);
  });
}

// Runs `fn` once a line queued `wait` seconds ahead is actually sounding.
const whenVoiced = (wait, fn) => (wait > 0.03 ? setTimeout(fn, wait * 1000) : fn());

// A line in a conversation: the panel already shows it, so the voice, and over the speaker's head when the
// Stage has them on screen (the attendant at a desk included); never along the bottom, where it would say it
// twice. The next line cuts it off.
export function voiceLine(name, text, rung, sex) {
  knowSex(name, sex);
  const t = String(text || '').trim();
  if (rung === 'log' || !name || !t) return;
  const res = say(name, t, false, 0, null, 'you');
  const seconds = Math.max(MIN_S, t.length * PER_CHAR_S, res ? res.delay + res.duration + 0.6 : 0);
  speakingTill(name, (res ? res.delay + res.duration : t.length * PER_CHAR_S) * 1000);
  const wait = res ? res.delay : 0;
  whenVoiced(wait, () => window.dispatchEvent(new CustomEvent('npc:speaking', { detail: { name, text: t, ms: (seconds - wait) * 1000, over: false, panel: true } })));
  return res ? res.delay + res.duration : t.length * PER_CHAR_S;
}
