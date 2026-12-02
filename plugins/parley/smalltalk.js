// parley: small talk anybody can make. The weather, the time, food, sleep, work, money,
// family, pets, music, the feeds, the past, the future, how you're feeling, and the
// catch-all questions ("do you like X", "have you ever", "what's your favourite").
//
// The lines are in talk/*.js, one object per topic:
//   match:   [regex | [regex, weight]]: read against the normalised line (parse.js).
//            A named group `thing` is echoed back as {thing}, pronouns swapped.
//   stances: { likes: [...], hates: [...] }: what this person thinks. Which one is a
//            hash of their id and the topic, so somebody's opinion of the rain holds
//            from one visit to the next. `flags.parley.stance: { rain: 'hates' }` sets it.
//   state:   a live reader below (weather, time, family...) that picks one of `states`
//            and fills its {vars} from the world as it is now.
//   terse / duty / robot / warm: lines for those registers of personality. The first
//            three replace the others; warm mixes in.
//   answer / yes / no: what they say when you answer a question they asked you back.
// Any pool may be split by relation tier (`{ stranger: [...], familiar: [...] }`).
//
// Sync and query-free: the clock and weather off the environment snapshot, family off
// the cached NPCs.

import { EVERYDAY } from './talk/everyday.js';
import { LIFE } from './talk/life.js';
import { BIG } from './talk/big.js';
import { ASKS } from './talk/asks.js';
import { MORE } from './talk/more.js';
import { PREFS } from './talk/prefs.js';
import { BELIEFS } from './talk/beliefs.js';
import { EXTRA } from './talk/extra.js';
import { APPROACH } from './talk/approach.js';
import { ROLE_LINES, ROLE_TOPICS } from './talk/roles.js';
import { world } from '../../server/engine/world.js';
import { getEnvironmentState, getZoneWeather } from '../../server/engine/environment.js';

export const SMALL_TALK = { ...ASKS, ...EVERYDAY, ...LIFE, ...BIG, ...PREFS, ...BELIEFS, ...APPROACH, ...ROLE_TOPICS };
// The extra ways to ask (more.js), and the dancers' and consorts' own lines (roles.js).
for (const [id, extra] of Object.entries(MORE)) if (SMALL_TALK[id]) SMALL_TALK[id] = { ...SMALL_TALK[id], match: [...(SMALL_TALK[id].match || []), ...extra] };
// The deepening pass (extra.js): every list there is added to the same list here,
// at any depth (stances.likes, states.wet, a tier inside a state).
const deepen = (base, add) => {
  if (Array.isArray(add)) return [...(Array.isArray(base) ? base : []), ...add];
  if (add && typeof add === 'object') {
    if (Array.isArray(base)) return { stranger: base, ...deepen({}, add), any: base };
    const out = { ...(base || {}) };
    for (const [k, v] of Object.entries(add)) out[k] = deepen(out[k], v);
    return out;
  }
  return add;
};
for (const [id, add] of Object.entries(EXTRA)) if (SMALL_TALK[id]) SMALL_TALK[id] = deepen(SMALL_TALK[id], add);
for (const [reg, topics] of Object.entries(ROLE_LINES)) {
  for (const [id, lines] of Object.entries(topics)) if (SMALL_TALK[id]) SMALL_TALK[id] = { ...SMALL_TALK[id], [reg]: lines };
}

const REGISTER = {
  gruff: 'terse', thug: 'terse', stoic: 'terse', quiet: 'terse', mercenary: 'terse',
  guard: 'duty', police: 'duty',
  robot: 'robot',
  stripper: 'stripper', consort: 'consort',
  chatty: 'warm', charity: 'warm', preacher: 'warm', tv_host: 'warm',
};
export const registerOf = (npc) => (npc?.flags?.consort ? 'consort' : npc?.flags?.stripper && !npc?.flags?.personality ? 'stripper' : REGISTER[npc?.flags?.personality]) || 'plain';

// ── Reading a line ───────────────────────────────────────────────────────────
const SWAP = { my: 'your', your: 'my', me: 'you', you: 'me', i: 'you', am: 'are', mine: 'yours', yours: 'mine', myself: 'yourself', yourself: 'myself' };
const swapPronouns = (s) => s.split(' ').map((w) => SWAP[w] ?? w).join(' ');
const cleanThing = (s) => {
  const t = swapPronouns(String(s || '').replace(/[?!]+/g, ' ').replace(/\s+/g, ' ').trim()).replace(/^(?:about|of|the idea of) /, '');
  return t && t.split(' ').length <= 5 ? t : '';
};

// → { id, w, thing } for the strongest small-talk topic in a normalised line, or null.
// The heaviest pattern wins; a tie goes to the longer match, so "do you like music"
// is music and not the catch-all "do you like".
export function smallTalkOf(t) {
  let best = null;
  for (const [id, topic] of Object.entries(SMALL_TALK)) {
    for (const m of topic.match || []) {
      const [re, w = 0.9] = Array.isArray(m) ? m : [m];
      const hit = re.exec(t);
      if (!hit) continue;
      const len = hit[0].length;
      if (!best || w > best.w || (w === best.w && len > best.len)) {
        best = { id, w, len, thing: hit.groups?.thing ? cleanThing(hit.groups.thing) : '' };
      }
    }
  }
  if (!best) return null;
  const { len, ...out } = best;
  return out;
}

// ── Live readers ─────────────────────────────────────────────────────────────
const env = () => { try { return getEnvironmentState(); } catch { return null; } };
const NUM = ['twelve', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven'];
export function spokenTime(mins) {
  const m = ((Math.round(mins) % 1440) + 1440) % 1440;
  let h = Math.floor(m / 60), mm = m % 60;
  const r = Math.round(mm / 5) * 5;
  if (r === 60) { h = (h + 1) % 24; mm = 0; } else mm = r;
  const name = (x) => (x === 0 ? 'midnight' : x === 12 ? 'midday' : NUM[x % 12]);
  const next = (h + 1) % 24;
  if (mm === 0) return h === 0 || h === 12 ? name(h) : `${name(h)} o'clock`;
  if (mm === 15) return `quarter past ${name(h)}`;
  if (mm === 30) return `half past ${name(h)}`;
  if (mm === 45) return `quarter to ${name(next)}`;
  if (mm < 30) return `${mm} past ${name(h)}`;
  return `${60 - mm} to ${name(next)}`;
}
const DAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const WET = new Set(['rain', 'sleet', 'thunderstorm', 'storm', 'acid']);
const SNOW = new Set(['snow', 'blizzard']);
const GREY = new Set(['cloudy', 'overcast']);
const MIST = new Set(['fog', 'haze']);
const firstName = (n) => String(n?.name || '').split(/\s+/)[0] || '';

function lover(npc) {
  const own = npc.flags?.parley?.knows || {};
  for (const [id, k] of Object.entries(own)) if ((typeof k === 'string' ? k : k?.kind) === 'lover') return world.npcs.get(id) || null;
  for (const n of world.npcs.values()) {
    const k = n.flags?.parley?.knows?.[npc.id];
    if (k && (typeof k === 'string' ? k : k.kind) === 'lover') return n;
  }
  return null;
}

// Each → { state, vars } from the world now. A reader with nothing to go on returns
// the `unknown` state, which every live topic has.
const LIVE = {
  weather(npc, player) {
    let cur = null, tempC = null;
    try { cur = getZoneWeather(player?.current_zone)?.current; } catch { /* no field */ }
    const e = env();
    if (!cur) cur = e?.currentWeatherType;
    if (Number.isFinite(e?.tempC)) tempC = Math.round(e.tempC);
    const state = !cur ? 'unknown' : WET.has(cur) ? (cur === 'acid' ? 'acid' : cur === 'thunderstorm' || cur === 'storm' ? 'storm' : 'wet')
      : SNOW.has(cur) ? 'snow' : GREY.has(cur) ? 'grey' : MIST.has(cur) ? 'fog' : cur === 'ash' ? 'ash' : cur === 'clear' ? 'clear' : 'unknown';
    return { state, vars: { temp: tempC == null ? '' : `${tempC} degrees` } };
  },
  temperature() {
    const t = env()?.tempC;
    if (!Number.isFinite(t)) return { state: 'unknown', vars: {} };
    const c = Math.round(t);
    return { state: c < 0 ? 'freezing' : c < 8 ? 'cold' : c < 18 ? 'mild' : c < 27 ? 'warm' : 'hot', vars: { temp: `${c} degrees` } };
  },
  time() {
    const e = env();
    if (!e || !Number.isFinite(e.minutes)) return { state: 'unknown', vars: {} };
    const h = Math.floor(e.minutes / 60) % 24;
    const state = h < 5 ? 'small_hours' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : h < 22 ? 'evening' : 'night';
    return { state, vars: { time: spokenTime(e.minutes) } };
  },
  day() {
    const d = DAYS[env()?.dayOfWeek] || '';
    if (!d) return { state: 'unknown', vars: {} };
    return { state: d === 'Saturday' || d === 'Sunday' ? 'weekend' : d === 'Friday' ? 'friday' : d === 'Monday' ? 'monday' : 'weekday', vars: { day: d } };
  },
  season() {
    const s = String(env()?.season || '');
    return s ? { state: s, vars: { season: s } } : { state: 'unknown', vars: {} };
  },
  family(npc) {
    const kin = [].concat(npc.flags?.kin || []).map((id) => world.npcs.get(id)).filter(Boolean).map(firstName).filter(Boolean);
    if (!kin.length) return { state: 'none', vars: {} };
    const list = kin.length === 1 ? kin[0] : `${kin.slice(0, -1).join(', ')} and ${kin[kin.length - 1]}`;
    return { state: 'kin', vars: { kin: list } };
  },
  partner(npc) {
    const l = lover(npc);
    return l ? { state: 'taken', vars: { partner: firstName(l) || 'somebody' } } : { state: 'none', vars: {} };
  },
};

// ── Choosing a line ──────────────────────────────────────────────────────────
const hashOf = (s) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  // murmur3's finaliser, so ids that differ in a last digit don't land together.
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
};

export function stanceOf(npc, id) {
  const topic = SMALL_TALK[id];
  const names = Object.keys(topic?.stances || {});
  if (!names.length) return null;
  const set = npc?.flags?.parley?.stance?.[id];
  if (set && topic.stances[set]) return set;
  const w = topic.weights || {};
  const total = names.reduce((s, n) => s + (w[n] ?? 1), 0);
  let r = (hashOf(`${npc?.id}|small|${id}`) % 10000) / 10000 * total;
  for (const n of names) { r -= w[n] ?? 1; if (r < 0) return n; }
  return names[names.length - 1];
}

const FALLBACK = {
  close: ['close', 'familiar', 'known', 'stranger'], familiar: ['familiar', 'known', 'stranger'],
  known: ['known', 'stranger'], stranger: ['stranger'], wary: ['wary', 'stranger'], hostile: ['hostile', 'wary', 'stranger'],
};
function tiered(entry, tier) {
  if (!entry) return null;
  if (Array.isArray(entry) || typeof entry === 'string') return [].concat(entry);
  for (const t of FALLBACK[tier] || ['stranger']) if (entry[t]?.length) return [].concat(entry[t]);
  return entry.any ? [].concat(entry.any) : null;
}

const fill = (line, vars) => String(line).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
// A line whose {var} has nothing to fill it is left out (no "{thing}?" said aloud).
const usable = (line, vars) => [...String(line).matchAll(/\{(\w+)\}/g)].every(([, k]) => ['name', 'first'].includes(k) || (vars[k] != null && vars[k] !== ''));

// The pool for a topic, as this person: their register's own lines, else the live
// state's or their stance's, with warm lines mixed in for the warm.
function poolOf(npc, player, id, tier, vars) {
  const topic = SMALL_TALK[id];
  const reg = registerOf(npc);
  let base = null;
  if (topic.state && LIVE[topic.state]) {
    const live = LIVE[topic.state](npc, player);
    Object.assign(vars, live.vars);
    base = tiered(topic.states?.[live.state], tier) || tiered(topic.states?.unknown, tier);
  }
  if (!base?.length && topic.stances) base = tiered(topic.stances[stanceOf(npc, id)], tier);
  if (!base?.length) base = tiered(topic.lines, tier);
  const own = reg !== 'plain' && reg !== 'warm' ? tiered(topic[reg], tier) : null;
  let pool = own?.length ? own : base || [];
  if (reg === 'warm' && topic.warm) pool = pool.concat(tiered(topic.warm, tier) || []);
  return pool.filter((l) => usable(l, vars));
}

// When they've asked you something back: what they say to your answer.
const YES = /\b(?:yes|love|like|enjoy|great|good|brilliant|fine|lovely|always|sure|definitely|course|loads|lots|plenty|do|did|have)\b/;
const NO = /\b(?:no|not|never|hate|awful|terrible|nothing|none|neither|nope|bad|horrible|cannot)\b/;
export const ANSWER_FALLBACK = {
  yes: ['Yeah?', 'Good for you.', 'Fair enough.', 'Huh. Nice.'],
  no: ['No? Fair enough.', 'Can\'t say I blame you.', 'Oh well.', 'Right.'],
  answer: ['Huh.', 'Fair enough.', 'Yeah, I can see that.', 'Is that right?', 'Okay. Noted.'],
};
export const ANSWER_TERSE = { yes: ['Huh.', 'Right.'], no: ['Right.', 'Hm.'], answer: ['Hm.', 'Right.', '*nods.*'] };

function answerPool(npc, id, parsed, tier) {
  const topic = SMALL_TALK[id] || {};
  const t = parsed.text || '';
  const yes = parsed.act === 'agree' || (YES.test(t) && !NO.test(t));
  const no = parsed.act === 'disagree' || (!yes && NO.test(t));
  const terse = registerOf(npc) === 'terse';
  const pick = (k) => tiered(topic[k], tier);
  const pool = (yes && pick('yes')) || (no && pick('no')) || pick('answer')
    || (terse ? ANSWER_TERSE : ANSWER_FALLBACK)[yes ? 'yes' : no ? 'no' : 'answer'];
  return pool;
}

// → { raw, key, asked, topic } or null. `answering` is the topic they last asked you
// about, when your line reads as the answer to it.
export function smallTalkLine(npc, player, { id, thing = '', answering = false, parsed = null }, { tier, used, rand = Math.random }) {
  if (!SMALL_TALK[id]) return null;
  const vars = { thing };
  const pool = answering ? answerPool(npc, id, parsed || {}, tier) : poolOf(npc, player, id, tier, vars);
  if (!pool?.length) return null;
  const fresh = pool.filter((l) => !used?.has(l));
  const from = fresh.length ? fresh : pool;
  const line = from[Math.floor(rand() * from.length)];
  used?.add(line);
  // A line that opens on a {var} ("{time}.") still starts with a capital.
  const raw = fill(line, vars).replace(/^(\s*(?:\*[^*]*\*\s*)?)([a-z])/, (m, pre, c) => pre + c.toUpperCase());
  // A line ending in a question asks you back; your next line may be the answer.
  const asked = !answering && /\?\s*$/.test(raw.replace(/\*[^*]*\*\s*$/, '').trim());
  return { raw, key: answering ? `small:${id}:answer` : `small:${id}`, asked, topic: id, mood: SMALL_TALK[id].mood || null };
}

// Whether a line reads as the answer to what they asked: a yes, a no, a plain remark,
// or more about the same topic. Anything clearer (a goodbye, a new question about
// something else) isn't.
export function answersAsked(parsed, askedId) {
  if (!askedId) return false;
  if (parsed.small?.id === askedId && !parsed.question) return true;
  if (['agree', 'disagree', 'unknown', 'praise', 'complain', 'joke'].includes(parsed.act) && !parsed.small) return true;
  return false;
}
