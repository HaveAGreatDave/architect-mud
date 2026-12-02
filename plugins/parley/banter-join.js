// Joining in: two NPCs are talking about something in the room (the engine's banter,
// server/engine/npc-banter.js), and you say what you think.
//
// A library thread can name the parley small-talk topic it's about (`topic` on the
// row: rent, sleep, ghosts). While that scene runs, or for half a minute after it
// ends, an unaddressed `say` that is on the topic, or that reads as agreeing or
// disagreeing, goes to the pair. On a yes or a no, whoever spoke last answers whether
// you backed them up; on a remark, the other one answers through the ordinary react(), so
// it's their own stance on the topic and moves the relationship like any small
// talk. A side taken moves warmth with both of them: by whether you agreed with
// what each thinks of the topic (their stance), how much they care about it, and
// what they already thought of you (swayFor). The other one says how they took it,
// the scene's next line waits for them, and you're then talking to the one who answered.
//
// RAM only, no queries, the same as the rest of parley.

import { world, getZoneNpcs } from '../../server/engine/world.js';
import { banterSceneIn, pauseBanter } from '../../server/engine/npc-banter.js';
import { parse } from './parse.js';
import { react, splitLine } from './react.js';
import { adjustRelation, getRelation, relationTier } from '../../server/engine/relations.js';
import { stanceOf } from './smalltalk.js';

// The one who spoke last, when you back them up and when you don't, by what they
// already think of you: warm (familiar, close), cold (wary, hostile), or plain.
// Lines are splitLine's shape: an optional *action*, then the words, unquoted.
export const REPLY = {
  with: {
    warm: ['See? You always get it.', '*grins at you.* Thank you.', "That's why I like you."],
    plain: ['Thank you. Somebody gets it.', "See? I'm not mad.", "Right? That's all I'm saying.", '*nods at you.* There you go.'],
    cold: ['Huh. Didn\'t expect that from you.', '*looks at you for a second.* Right. Well. Thanks.', "Fine. You're right for once."],
  },
  against: {
    warm: ['Oh, not you as well.', '*laughs.* You would, wouldn\'t you.', "We'll have to agree to disagree on this one."],
    plain: ["Well, that's your opinion.", 'Hm. Maybe.', "You haven't heard the half of it.", "*frowns.* I don't think so."],
    cold: ['Nobody asked you.', '*turns away from you.* Figures.', 'Course you would.'],
  },
};
// The other one, pleased or annoyed with you by whether you came down on their side.
export const SIDED = {
  annoyed: ["Oh, don't you start.", 'Great. Now there are two of you.', '*rolls their eyes.*', 'You would say that.'],
  pleased: ['Thank you.', "See? It isn't just me.", "*points at you.* That's what I said.", 'There you go. Told you.'],
};

// What siding with somebody, or against them, does to how they think of you.
// [agreed, disagreed] warmth by their tier: a friend forgives a difference of opinion
// and is glad of the support; somebody already cold to you barely thaws when you
// agree and takes a disagreement as one more thing.
const SWAY = {
  close: [3, -1], familiar: [3, -1], known: [2, -2], stranger: [2, -2], wary: [1, -3], hostile: [1, -4],
};
// How much they care about the topic, from their stance on it (smalltalk.js stanceOf).
// A shrug of a stance halves it; a topic with no stances at all is in between.
const LUKEWARM = new Set(['meh', 'shrug', 'unsure', 'middle', 'torn', 'mixed', 'sometimes', 'fine', 'none', 'neither', 'stoic', 'careful', 'pragmatic', 'practical', 'resigned', 'unbothered']);
export function convictionOf(npc, topic) {
  const st = stanceOf(npc, topic);
  if (!st) return 0.75;
  return LUKEWARM.has(st) ? 0.5 : 1;
}
const mood = (tier) => (tier === 'close' || tier === 'familiar' ? 'warm' : tier === 'wary' || tier === 'hostile' ? 'cold' : 'plain');

// The warmth one of them gives you for agreeing (or not) with what they think.
// Never rounds a real reaction to nothing.
export function swayFor(player, npc, topic, agreed) {
  const tier = relationTier(getRelation(player, npc.id));
  const base = (SWAY[tier] || SWAY.stranger)[agreed ? 0 : 1];
  const n = base * convictionOf(npc, topic);
  return { tier, warmth: Math.sign(n) * Math.max(1, Math.round(Math.abs(n))) };
}
// Topics near enough that a line on one answers a talk about the other.
const RELATED = {
  rent: ['neighbours', 'money', 'area'], neighbours: ['rent', 'area', 'noise'], money: ['rent', 'work', 'shopping'],
  leaving: ['city', 'area', 'future'], area: ['city', 'safety', 'neighbours'], safety: ['police', 'area'],
  work: ['boss', 'worst_job', 'money', 'me_tired'], boss: ['work', 'worst_job'], sleep: ['me_tired', 'noise'],
  machines_rights: ['machines', 'tech'], broadcast: ['games', 'sport_play'], augments: ['chrome_ethics', 'kids_today'],
  pets: ['animals'], food: ['cooking', 'last_meal', 'me_hungry'], music: ['dancing'], ghosts: ['religion'],
};
const near = (a, b) => a === b || (RELATED[a] || []).includes(b);

// A yes or a no to what was just said, in plainer words than parse's acts cover.
const AGREE = /\b(?:i agree|agreed|you are right|(?:he|she|they) (?:is|are) right|exactly|same here|me too|too right|fair point|totally|absolutely|true that|so true|definitely)\b/;
const DISAGREE = /\b(?:i disagree|no way|nonsense|rubbish|you are wrong|(?:he|she|they) (?:is|are) wrong|not true|that is not right|come off it|do not agree|i doubt it|bollocks)\b/;
export function sideOf(parsed) {
  const t = `${parsed.text || ''} ${String(parsed.raw || '').toLowerCase()}`;
  if (DISAGREE.test(t) || parsed.act === 'disagree') return 'against';
  if (AGREE.test(t) || parsed.act === 'agree') return 'with';
  return null;
}

// A word of your line that they've used (four letters or more, not a filler word),
// a trailing s dropped: "the trains are shut" answers a talk about the line being shut.
const FILLER = new Set(['that', 'this', 'with', 'have', 'they', 'them', 'there', 'their', 'what', 'about', 'just', 'like', 'your', 'been', 'were', 'would', 'could', 'should', 'some', 'when', 'then', 'than', 'from', 'into', 'only', 'really', 'think', 'know', 'yeah', 'well', 'said', 'says', 'going', 'every', 'thing', 'things', 'still', 'never', 'always', 'even', 'much', 'very', 'does', 'make']);
const words = (s) => new Set(String(s).toLowerCase().replace(/[^a-z' ]/g, ' ').split(/\s+/)
  .map((w) => w.replace(/'s$/, '').replace(/s$/, '')).filter((w) => w.length >= 4 && !FILLER.has(w)));
export function sharesWord(text, said = []) {
  const theirs = words(said.join(' '));
  for (const w of words(text)) if (theirs.has(w)) return true;
  return false;
}

const PAUSE_MS = 8000;
const SIDE_GAP_MS = 2200;
const pick = (pool, rand) => pool[Math.floor(rand() * pool.length)];

// → { npc, out, other, side } when the line joined the pair's talk, else null. Pure
// apart from react()'s own effects; the caller says it to the room.
export function joinBanter(player, text, zoneId, { canTalk = () => true, rand = Math.random } = {}) {
  const scene = banterSceneIn(zoneId);
  if (!scene?.topic) return null;
  const here = getZoneNpcs(zoneId).filter((n) => scene.participants.includes(n.id) && canTalk(n));
  if (!here.length) return null;
  const parsed = parse(text);
  const side = sideOf(parsed);
  // On the topic: parley reads it as that topic or a near one, or it picks up a word
  // they've used (then it's an answer on the scene's own topic).
  const ownTopic = parsed.small && near(scene.topic, parsed.small.id);
  const echoes = !parsed.small && !side && !['greet', 'farewell', 'insult', 'flirt', 'thank', 'order_drink', 'gibberish'].includes(parsed.act)
    && sharesWord(text, scene.said);
  const onTopic = ownTopic || echoes;
  if (!onTopic && !side) return null;
  if (side) parsed.act = side === 'with' ? 'agree' : 'disagree';
  if (echoes) parsed.small = { id: scene.topic, w: 0.6, thing: '' };

  const last = here.find((n) => n.id === scene.lastSpeaker) || here[0];
  const listener = here.find((n) => n !== last) || null;
  const npc = side ? last : (listener || last);
  const other = here.find((n) => n !== npc) || null;
  // A yes or a no backs them up or doesn't; a remark gets their own stance through react().
  let out, sideLine = null;
  const sway = {};
  if (side) {
    // The one who spoke last: you backed their view or you didn't. Their reply is
    // picked by what they thought of you before you spoke.
    const agreed = side === 'with';
    const mine = swayFor(player, npc, scene.topic, agreed);
    out = { line: splitLine(pick(REPLY[side][mood(mine.tier)], rand)), key: `banter:${side}`, ended: false };
    adjustRelation(player, npc.id, { familiarity: 1, warmth: mine.warmth, reason: `parley:banter_${side}` });
    sway[npc.id] = mine.warmth;
    // The other one: on the same side as the speaker if their stance on the topic is
    // the same, and then they count it the same way, at half.
    if (other) {
      const same = stanceOf(other, scene.topic) != null && stanceOf(other, scene.topic) === stanceOf(npc, scene.topic);
      const theirs = swayFor(player, other, scene.topic, same ? agreed : !agreed);
      const w = same ? Math.sign(theirs.warmth) * Math.max(1, Math.round(Math.abs(theirs.warmth) / 2)) : theirs.warmth;
      adjustRelation(player, other.id, { warmth: w, reason: `parley:banter_${side}` });
      sway[other.id] = w;
      sideLine = splitLine(pick(SIDED[w > 0 ? 'pleased' : 'annoyed'], rand));
    }
  } else out = react(npc, player, { ...parsed, act: 'small_talk' }, { room: here });
  if (!out?.line) return null;
  return { npc, out, other, side, sideLine, sway, running: scene.running };
}

// Said out loud, the scene held while they answer. True when the line was taken.
export function joinAndSay(player, text, zoneId, broadcast, toRoom, opts = {}) {
  const j = joinBanter(player, text, zoneId, opts);
  if (!j) return null;
  if (j.running) pauseBanter(zoneId, PAUSE_MS);
  toRoom(j.npc, j.out.line, zoneId, broadcast, null);
  if (j.sideLine) setTimeout(() => {
    const o = world.npcs.get(j.other.id);
    if (o && o.zone_id === zoneId) toRoom(o, j.sideLine, zoneId, broadcast, null);
  }, SIDE_GAP_MS);
  return j;
}
