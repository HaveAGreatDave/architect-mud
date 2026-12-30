// Asking a table's regular for a game in your own words.
//
// plugins/parley reads a typed or spoken line and asks `npc.request` whether somebody wants it. A chess
// regular (chess-practice.js) wants anything that sounds like a challenge: "chess?", "fancy a game?", "I bet
// I can beat you". Talk that's only about chess ("who taught you chess?") gets an offer back, and a yes to
// that is a challenge too.
//
// `readChess` is pure: it takes parley's normalised text (lower case, contractions spelled out, the NPC's own
// name taken out) and says 'ask', 'talk' or null. Nothing here names anybody.

import { isNpcAsleep } from '../../server/engine/ai-behaviour.js';
import { askRegular, regularHome, regularLine } from './chess-practice.js';

// "chest" and "cheese" are what a microphone hears for it, so they count only where the game would be.
const CHESS = /\b(?:chess|chessboard|game of (?:ches|chest|cheese)|play (?:ches|chest))\b/;

// A no: a negative with nothing but filler between it and the game. "Not busy? Fancy a game" isn't one.
const FILLER = '(?: (?:really|ever|even|want|wanting|wanna|fancy|feel|like|care|for|to|in|the|mood|up|a|any|another|more|of|that|your|into|interested|playing|play|good|bad|at))*';
const REFUSE = new RegExp(`\\b(?:do not|does not|will not|would not|can not|not|never|hate|despise|sick|bored|tired|rather not|no more|no)${FILLER} (?:chess|play|playing|game|games|match)\\b`);
const WHY_NOT = /\bwhy (?:not|do not|do we not)\b|\bdo not you\b|\bnot (?:bad|terrible|too bad) at\b/;

// Said about chess: an invitation whatever else is in the line...
const INVITE = /\b(?:play me|play you|with me|against me|against you|fanc(?:y|ies)|want to play|want a|wanna|let(?:s| us)|challeng\w*|(?:can|could|will|would|never|bet|gonna|going to|not) (?:beat|thrash|destroy) (?:you|me)|take you on|a (?:quick |friendly |proper |little |real )?(?:game|match|round)|another|rematch|again|would (?:like|love)|up for|down for|how about|what about|shall we|teach me|you and me|time for|ready for)\b/;
// ...or one that's over, or not wanted now ("thanks for the game of chess", "not now, chess later")...
const PAST = /\b(?:thanks?|earlier|yesterday|last (?:time|night|week|game)|later|not now|no time|(?:good|great|nice|close) (?:game|match)|lost|won|ever (?:lose|lost|win|won))\b|^who\b/;
// ...or only talk about it: a question, an opinion, the set on the table.
const ABOUT = /\b(?:talk|tell me|hear|know|read|think|say) (?:\w+ ){0,3}about\b|^(?:who|when|where|which|what|why|how)\b|\b(?:can|could|do|did|have|are|were) you (?:\w+ ){0,2}(?:play|played|like|good|enjoy|know|into|watch|learn|love)\b|\bchess ?(?:board|set|table|pieces?|players?|champions?|club|books?|openings?|problems?|puzzles?|masters?)\b|^i (?:\w+ )?(?:love|like|enjoy|used|play|played|learned|learnt|know|have|was)\b|^i am (?:\w+ )?(?:good|great|bad|terrible|rubbish|decent|better|best|a)\b|^i beat you\b|\bchess is\b|\byou are (?:\w+ )?(?:good|great|bad|terrible|rubbish|decent|a)\b/;

// Without the word, only what a chess player would take for it, and nothing that's plainly another game.
const OTHER = /\b(?:poker|cards?|dice|slots|darts|pool|snooker|hockey|puck|baseball|deadball|football|ball|guitar|piano|music|songs?|tune|record|video|fight|duel|race|drink|drinking|wrestle|watch|see|seen|catch|tickets?)\b/;
const PLAIN = [
  /\b(?:fancy|want|wanna|up for|down for|how about|what about|care for|let(?:s| us) have|(?:shall|can|could) we have|time for|ready for|give me|owe me|would (?:like|love)|challenge you to|set up)\b(?: \w+){0,2} (?:a|another|one more|quick) (?:\w+ )?(?:game|match|round|rematch)\b/,
  /\b(?:fancy|want|wanna|how about|time for|ready for|care for|up for|down for) (?:a|another|one more) (?:\w+ )?(?:game|match|round|rematch)\b/,
  /^(?:(?:a|another|one more|quick) )+(?:\w+ )?(?:game|match|round)\b|^game$/,
  /\b(?:want to|wanna|fancy|shall we|let(?:s| us)|(?:can|could) (?:we|i)|will you|would you like to|here to|came to|come and|come|sit down and) (?:a )?play(?:ing)?\b(?! (?:that|something|it|dead|along|with yourself|an? (?!(?:\w+ )?(?:game|match|round)\b)))/,
  /\bplay (?:me|with me|against me|you|against you|again)\b/,
  /\bi bet (?:you )?(?:that )?i (?:can|could|will|would) (?:beat|thrash) you\b(?! (?:up|to|down))|\byou (?:can not|could not|could never|will never) (?:beat|thrash) me\b/,
  /\brematch\b|\bi challenge you\b|\btake you on\b|\bset (?:them|the pieces|the board|it) up\b|\bset up the (?:pieces|board)\b/,
];

// The answer to "do you want a game?".
const YES = /^(?:(?:oh|hell|well|ah|um) )?(?:yes|sure|okay|alright|all right|right|go on|go for it|fine|why not|of course|absolutely|definitely|please|love to|gladly|deal|you are on|i would (?:love|like)|i will|i do|i am (?:in|game|ready|up)|let(?:s| us)|bring it|ready|play|good|great|if you|sounds good|could do|might as well|do it|then)\b/;

// → 'ask' (they want a game), 'talk' (chess came up), or null (nothing to do with it, or a no).
export function readChess(text, { offered = false } = {}) {
  const t = String(text || '').replace(/[?!]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return null;
  const chess = CHESS.test(t);
  if (REFUSE.test(t) && !WHY_NOT.test(t)) return null;
  if (offered && YES.test(t)) return 'ask';
  if (chess) return PAST.test(t) || (ABOUT.test(t) && !INVITE.test(t) && !WHY_NOT.test(t)) ? 'talk' : 'ask';
  if (OTHER.test(t)) return null;
  return PLAIN.some((re) => re.test(t)) ? 'ask' : null;
}

// Who's been asked "do you want a game?", and till when a yes answers it. RAM only.
const OFFER_MS = 60_000;
const offers = new Map();   // `${playerId}|${npcId}` → ms

// The regular's answer to a line, or null when it isn't about a game. → { line, key, ended }
export function chessTalk(table, npc, player, parsed, now = Date.now()) {
  if (isNpcAsleep(npc)) return null;
  const on = !!table.game && !table.game.isOver();
  if (on && table.seatedIndex(player.id) >= 0) return null;   // you're playing them already
  const k = `${player.id}|${npc.id}`, offered = (offers.get(k) || 0) > now;
  offers.delete(k);
  const said = readChess(parsed.text, { offered });
  if (!said || (parsed.act === 'insult' && said !== 'ask')) return null;   // "fancy a game, loser?" is still asking
  if (said === 'ask') {
    const r = askRegular(table, player);
    if (!r.line) return { line: regularLine(npc, 'out', "Not now. The board's at home. Ask me there."), key: 'chess:out' };
    r.seat?.().then(() => table.pushPaneAll()).catch((e) => console.error('[gametable] chess request:', e.message));
    return { line: r.line, key: r.ok ? 'chess:yes' : 'chess:no', ended: r.ok };
  }
  if (on || !regularHome(table)) return null;
  offers.set(k, now + OFFER_MS);
  return { line: regularLine(npc, 'offer', 'I play. Do you want a game?'), key: 'chess:offer' };
}

export const _test = { offers };
