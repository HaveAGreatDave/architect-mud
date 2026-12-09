// Accent smoke: where ORACLE puts its accents.
//
//   node scripts/voice/accent-smoke.mjs
//
// Runs in the voice gates beside smoke.mjs. smoke.mjs checks sounds; this checks the
// phrase-level marks placeAccents writes into the run (see the mark list above
// isLong in client/shared/audio-engine.js):
//   '+'   the light nucleus, one per phrase
//   '^'   the held nucleus of a sold line (opt.excite, as speak() takes it)
//   '_M'  a minor break nobody typed, in a long unpunctuated stretch
//   a missing '*' on a content word: given (said before) or the tail of a compound
// and that the word-level rules it builds on (caps emphasis, function-word
// deaccenting, the phrase-edge exemption) still do what they did.
//
// Needs no browser, DB or network.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const load = (p) => new Function(readFileSync(join(ROOT, p), 'utf8'))();

globalThis.window = globalThis;
load('client/shared/formant-cmudict.js');
load('client/shared/audio-engine.js');
const A = globalThis.AudioEngine;
if (!A?._phonemesFor) { console.error('✗ audio-engine did not expose its debug hooks'); process.exit(1); }

let fails = 0;
// '~' is a secondary stress, not an accent: the accent checks read past it, and the
// stress checks at the end read it with `sayAll`
const sayAll = (t, opt = {}) => A._phonemesFor(t, { marks: true, ...opt }).join(' ');
const say = (t, opt = {}) => A._phonemesFor(t, { marks: true, ...opt }).filter(p => p !== '~').join(' ');
const count = (s, tok) => s.split(' ').filter(p => p === tok).length;

function check(label, cond, text, got) {
  if (cond) return;
  fails++;
  console.error(`  ✗ ${label}\n      "${text}"\n      got ${got}`);
}
const has = (label, text, want, opt) => { const g = say(text, opt); check(`${label} (want ${want})`, g.includes(want), text, g); };
const lacks = (label, text, bad, opt) => { const g = say(text, opt); check(`${label} (not ${bad})`, !g.includes(bad), text, g); };
const marks = (label, text, tok, n, opt) => { const g = say(text, opt); check(`${label} (${n} × ${tok})`, count(g, tok) === n, text, g); };

// ── 1. a nucleus in every phrase ─────────────────────────────────────────────
has('the nucleus is the last content word', 'The goalie made a save.', 'S + * EY V');
marks('…and there is one of it', 'The goalie made a save.', '+', 1);
marks('one per phrase', 'He shoots. He scores.', '+', 2);
marks('a comma is a phrase too', 'Vale shoots, and the goalie saves.', '+', 2);
has('the last caps word wins over a later content word', 'it is GONE now', 'G + ! AO N');
lacks('…so the content word after it is not the nucleus', 'it is GONE now', '+ * AW');
lacks('a function word is never the default nucleus', 'look at me', '+ * IY');
has('…the last content word is', 'look at me', 'L + * UH K');
// '+' asks for no hold; only a sold line gets '^', and it replaces the '+'.
marks('a calm line has no held nucleus', 'The goalie made a save.', '^', 0);
has('a sold line holds the same vowel', 'The goalie made a save.', 'S * ^ EY V', { excite: 1 });
marks('…and drops the light mark there', 'The goalie made a save.', '+', 0, { excite: 1 });
has('a sold line still holds the caps word', 'He shoots. He SCORES!', 'K ! ^ AO R Z', { excite: 1 });
marks('…one held vowel per sentence', 'He shoots. He SCORES!', '^', 2, { excite: 1 });

// ── 2. given/new ─────────────────────────────────────────────────────────────
has('a repeated word loses its accent', 'He made a save and then another save.', 'S EY V __');
has('…and the nucleus moves to the new word', 'He made a save and then another save.', 'AX N + * AH DH ER');
has('the first mention keeps its accent', 'He made a save and then another save.', 'S * EY V');
has('a plural is the same word said again', 'One goal, then two goals.', 'G OW L Z');
has('a caps repeat keeps its accent', 'He made a save and another SAVE.', 'S + ! EY V');
{
  const t = 'dogs chase cats but cats run';
  const g = say(t);
  check('a repeat after a contrast word keeps its accent', count(g.replace(/\+ /g, ''), '*') === 5, t, g);
}
marks('a phrase of nothing but given words gets its accent back', 'Vale. Vale!', '+', 2);

// ── 3. minor breaks ──────────────────────────────────────────────────────────
const LONG = 'The forward carries the puck through the neutral zone and drops it back to the defenceman at the point';
has('a long unpunctuated stretch breaks before a conjunction', LONG, 'Z + * OW N _M AX N D');
marks('…once', LONG, '_M', 1);
marks('…and each half has its nucleus', LONG, '+', 2);
marks('an ordinary line is unchanged', 'Vale takes it down the left side and fires a shot on goal', '_M', 0);
marks('a short line never breaks', 'He went to the shop with his dog', '_M', 0);
marks('a written comma resets the count', 'The forward carries the puck through the zone, and drops it back to the point', '_M', 0);

// ── 4. compound stress ───────────────────────────────────────────────────────
has('noun-noun leans on the first (fire station)', 'Meet me at the fire station.', 'F + * AY ER _ S T EY SH AX N');
has('ice rink', 'The ice rink is closed.', '* AY S _ R IH NG K');
has('the White House is an exception', 'the White House', 'W + * AY T _ HH AW S');
has('a street name leans on the name', 'Dray St.', 'D R + * EY _ S T R IY T');
has('an adjective is not a compound', 'an old station', 'S T + * EY SH');
has('nor is a material', 'a stone house', 'HH + * AW S');
has('nor a number', 'two teams', 'T + * IY M Z');
has('town hall is accented on the hall', 'the town hall', 'HH + * AO L');

// ── what was already true ────────────────────────────────────────────────────
has('caps inside prose is emphatic', 'it is GONE now', 'G + ! AO N');
has('an all-caps short line is a shout', 'FUCK!', 'F + ! AH K');
lacks('an all-caps long line is a banner', 'THIS IS THE COLDWATER EVENING REPORT, LIVE ON NINE.', '!');
has('a function word is deaccented', 'the end of the road', 'AX V _ DH AX');
lacks('…and carries no stress', 'the end of the road', 'DH * AH');
has('nothing reduces at a phrase edge', 'look at me', 'M * IY');
// Without opt.marks the debug hook hides '+', so checks about sounds need not spell it.
lacks('the light nucleus is hidden unless asked for', 'The goalie made a save.', '+', { marks: false });

// ── stress inside the word (2026-11-28) ──────────────────────────────────────
const hasAll = (label, text, want) => { const g = sayAll(text); check(`${label} (want ${want})`, g.includes(want), text, g); };
hasAll('a secondary stress is kept', 'the afternoon', '~ AE F T ER N');
hasAll('two primaries: the last is the stress', 'nineteen', 'N ~ AY N T + * IY N');
hasAll('...and the rhythm rule moves it back before a stress', 'nineteen people came', 'N * AY N T ~ IY');
hasAll('...as it does for outside', 'outside work is hard', '* AW T S ~ AY D');
hasAll('...but not at the end', 'he went outside', '~ AW T S + * AY D');
hasAll('a deaccented word keeps its stress as a secondary', 'a conversation, then another conversation', 'K ~ AA N V ER S ~ EY SH');
hasAll('an initialism is stressed on its last letter', 'we watched TV', 'T ~ IY V + * IY');
lacks('...and is never shouted', 'we watched TV', '!');
has('a capital word is still emphatic', 'I said NO', 'N + ! OW');
has('a pair word before an object is the verb', 'Record the show.', 'R AX K * AO R D');
has('...after a noun subject too', 'The workers protest the cuts.', 'P R AX T * EH S');
has('...but not after a determiner', 'The record the band made.', 'R * EH K ER D');
has('a contrast takes the scoop (L+H*)', 'I asked for tea, not coffee.', 'K + % * AA');
has('...before the nucleus too', 'Only Martha knew.', 'M % * AA R');
lacks('...but an offer of two is not a contrast', 'Do you want tea or coffee?', '%');

// ── clause breaks in a long line (2026-12-01) ────────────────────────────────
// Before a conjunction or relative word a break comes after 7 syllables, in a stretch of 16 or more
has('a long stretch breaks before "and" after 7 syllables', 'I remember getting caught out in the rain and thinking well that was a stupid thing to do', 'EY N _M AX N D');
has('...and before a relative word', 'There was a man from the harbour who sold me a boat with a hole in the bottom of it', 'B ER _M HH');
marks('...but not in a short stretch', 'He went to the shop and bought some bread', '_M', 0);

// ── words said one way in every context, until 2026-12-01 ────────────────────
const word = (text, w) => {   // the phones of the n-th word, marks dropped
  // a glottal or flapped T (TQ, DT) is still the T the check means
  const ph = A._phonemesFor(text, { seed: 'x' }).map(p => (p === 'TQ' || p === 'DT' ? 'T' : p)), out = []; let cur = [];
  for (const c of ph) { if (/^_/.test(c)) { if (cur.length) out.push(cur.filter(p => !/^[*!+~%^=]$/.test(p)).join(' ')); cur = []; } else cur.push(c); }
  if (cur.length) out.push(cur.filter(p => !/^[*!+~%^=]$/.test(p)).join(' '));
  return out[text.replace(/[.,!?]/g, '').split(' ').findIndex(t => t.toLowerCase() === w)];
};
const says = (label, text, w, want) => { const g = word(text, w); check(`${label} (want ${want})`, g === want, text, g); };
says('a teardrop', 'A tear ran down her face.', 'tear', 'T IH R');
says('...and the verb', 'Do not tear the page.', 'tear', 'T EH R');
says('a row is a quarrel before "about"', 'They had a row about money.', 'row', 'R AW');
says('...and a line of seats otherwise', 'Sit in the front row.', 'row', 'R OW');
says('content after "be" is the adjective', 'I am content.', 'content', 'K AX N T EH N T');
says('"excuse me" voices its /z/', 'Excuse me.', 'excuse', 'IH K S K Y UW Z');
says('...the noun does not', 'That is no excuse.', 'excuse', 'IH K S K Y UW S');
says('"to house them" voices its /z/', 'We can house them here.', 'house', 'HH AW Z');
says('"he wound the clock" is the past of wind', 'He wound the clock.', 'wound', 'W AW N');
says('an -ate verb keeps a full vowel', 'Separate the eggs.', 'separate', 'S EH P ER EY T');
says('...the adjective reduces it', 'Keep them separate.', 'separate', 'S EH P ER AX T');
// -id and -it keep their /ɪ/ (the lexicon gave most of them a schwa: "stuhpd")
says('"stupid" is stoo-pid', 'That was stupid.', 'stupid', 'S T UW P IH D');
says('"limit" is LIM-it', 'Know your limit.', 'limit', 'L IH M IH T');
// a function word at a phrase end takes its strong form
says('a stranded "to" is "too"', 'If you need me to.', 'to', 'T UW');
says('..."of" and "and" too', 'What is it made of?', 'of', 'AH V');
says('...but not mid-phrase', 'I want to go.', 'to', 'T AX');

// North West English ('nw'): non-rhotic like RP, but short BATH, STRUT as FOOT, no flap.
const NW = { accent: 'nw' };
has('nw: BATH keeps the short /a/', 'a hot bath', 'AEN', NW);
lacks('nw: no RP long BATH', 'a hot bath', 'AAR', NW);
has('nw: STRUT is FOOT', 'I love it', 'UH', NW);
lacks('nw: STRUT never AH', 'I love it', 'AH', NW);
lacks('nw: non-rhotic', 'the car park', 'R', NW);
has('nw: linking-r', 'far away', 'R', NW);
lacks('nw: no flap', 'a bit of butter', 'DX', NW);
has('nw: CLOTH is LOT', 'a bad cough', 'LOTN', NW);
has('nw: THOUGHT is AON', 'a long talk', 'AON', NW);
has('nw: GOOSE fronted', 'the food', 'UWN', NW);
has('nw: FACE', 'the same day', 'EYN', NW);
has('nw: NURSE', 'the first bird', 'ERN', NW);
has('nw: SQUARE long', 'the square', 'EHN', NW);
has('rp: yod after t', 'a tune', 'T Y', { accent: 'rp' });
lacks('rp: no yod in too', 'too soon', 'Y', { accent: 'rp' });
lacks('rp: lettER is a schwa', 'the water', 'ERR', { accent: 'rp' });
has('rp: NURSE stays', 'the first bird', 'ERR', { accent: 'rp' });
has('rp: LOT is rounded', 'a hot day', 'LOTR', { accent: 'rp' });
has('rp: CLOTH is LOT', 'a bad cough', 'LOTR', { accent: 'rp' });
has('rp: TRAP is its own', 'a black cat', 'AER', { accent: 'rp' });
has('rp: BATH stays long', 'the bath', 'AAR', { accent: 'rp' });
has('rp: GOOSE fronted', 'the food', 'UWR', { accent: 'rp' });
has('nw: yod after t', 'a tune', 'T Y', NW);
has('nw: yod after n', 'the news', 'N Y', NW);
lacks('nw: no yod where it is spelt oo', 'too soon', 'Y', NW);
has('nw: glottal t before -le', 'a little one', 'TQ', NW);
lacks('nw: lettER is a schwa', 'the water', 'ERN', NW);

if (fails) { console.error(`\n✗ accent:smoke: ${fails} failure(s)`); process.exit(1); }
console.log('✓ accent:smoke clean.');
