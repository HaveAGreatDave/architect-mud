// parley regression suite, run by tests/regress.js. The parser against a table of
// lines, then a conversation with a made-up barkeep in memory: greeting, insults
// (warmth and mood), a deflect for gibberish, no repeats, topics, and the end.
import { parse } from './parse.js';
import { answer, partnerOf, _test } from './index.js';
import { _resetTalks, splitLine } from './react.js';
import { converse, _resetGossip, _resetOverheard } from './company.js';
import { getRelation } from '../../server/engine/relations.js';
import { npcMoodOf } from '../../server/engine/npc-mood.js';
import { world } from '../../server/engine/world.js';
import { _setHintChance, HINT_CHANCE, withHint } from './hints.js';
import { sportsMention, sportsSituation, interestOf, exchangeFor, _resetExchanges } from './sports.js';
import { namedPerson, relationBetween, _resetNames } from './people.js';
import { sideOf, politicsLine, politicsMention, opposed } from './politics.js';
import { _test as banter } from '../sports-banter/index.js';
import { makeLeague } from '../sports-banter/fans.js';
import { joinBanter, SIDED, REPLY } from './banter-join.js';
import { _banterTest } from '../../server/engine/npc-banter.js';

// [line, expected act]
const TABLE = [
  ['hello', 'greet'], ['hi there', 'greet'], ['hey lowry', 'greet'], ['evening', 'greet'], ['good morning!', 'greet'],
  ['yo', 'greet'], ['howdy partner', 'greet'], ['hiya', 'greet'], ['heya mate', 'greet'], ['nice to meet you', 'greet'],
  ['bye', 'farewell'], ['goodbye then', 'farewell'], ['see you around', 'farewell'], ['good night', 'farewell'], ['i should go', 'farewell'],
  ['cya', 'farewell'], ['take care', 'farewell'], ['gotta go', 'farewell'],
  ['thanks', 'thank'], ['thank you so much', 'thank'], ['cheers', 'thank'], ['thx', 'thank'], ['much obliged', 'thank'], ['appreciate it', 'thank'],
  ['you are an idiot', 'insult'], ['shut up', 'insult'], ['you smell terrible', 'insult'], ['screw you', 'insult'], ['what a dump', 'insult'],
  ['i hate you', 'insult'], ['useless old man', 'insult'], ['you look awful', 'insult'], ['piss off', 'insult'], ['moron', 'insult'],
  ['you are gorgeous', 'flirt'], ['i like you', 'flirt'], ['come here often?', 'flirt'], ['you look lovely tonight', 'flirt'], ['marry me', 'flirt'],
  ['kiss me', 'flirt'], ['are you single?', 'flirt'], ['i fancy you', 'flirt'],
  ['sorry', 'apologise'], ['i am sorry about that', 'apologise'], ['my bad', 'apologise'], ['forgive me', 'apologise'], ['soz', 'apologise'],
  ['i did not mean it', 'apologise'],
  ['this is a great bar', 'praise'], ['nice place', 'praise'], ['brilliant', 'praise'], ['well done', 'praise'], ['nice vest', 'praise'],
  ['that glass is clean', 'praise'], ['not bad', 'praise'], ['love this place', 'praise'], ['impressive', 'praise'],
  ['how are you?', 'ask_feeling'], ['how is your day', 'ask_feeling'], ['you okay?', 'ask_feeling'], ['rough night?', 'ask_feeling'],
  ['how is business', 'ask_feeling'], ['sup', 'ask_feeling'], ['how have you been', 'ask_feeling'], ['long shift?', 'ask_feeling'],
  ['can i get a beer', 'order_drink'], ['pour me a whiskey', 'order_drink'], ['i would like a gin', 'order_drink'], ['same again', 'order_drink'],
  ['another one', 'order_drink'], ['a pint please', 'order_drink'], ['what do you recommend', 'order_drink'], ['get me a vodka', 'order_drink'],
  ['haha', 'joke'], ['lol', 'joke'], ['just kidding', 'joke'], ['knock knock', 'joke'],
  ['this is overpriced', 'complain'], ['the beer is warm beer', 'complain'], ['what a rip off', 'complain'], ['slow service', 'complain'],
  ['not great', 'complain'],
  ['yes', 'agree'], ['sure', 'agree'], ['exactly', 'agree'], ['fair enough', 'agree'], ['of course', 'agree'], ['yep', 'agree'],
  ['no', 'disagree'], ['nah', 'disagree'], ['not really', 'disagree'], ['nonsense', 'disagree'],
  ['tell me about the hotel', 'ask_about'], ['what is with the vest?', 'ask_about'], ['why do you polish that glass?', 'ask_about'],
  ['how do i rent a room?', 'ask_about'], ['the embassy', 'ask_about'], ['what is coldwater like?', 'ask_about'], ['who plays poker here?', 'ask_about'],
  ['asdfgh', 'gibberish'], ['zzzzzz', 'gibberish'], ['qwrtp', 'gibberish'],
  ['the quantum potato manifesto', 'unknown'], ['purple monkey dishwasher', 'unknown'],
];
const TOPICS = {
  embassy: ['embassy', 'hotel', 'this place'], vest: ['vest'], glass: ['glass'], rooms: ['room', 'rent'],
  city: ['coldwater'], poker: ['poker'],
};

const NPC = {
  id: 'npc_regress_parley', name: 'Lowry Regress', zone_id: 'zone_regress_parley',
  flags: { parley: {
    topics: TOPICS,
    react: {
      greet: { stranger: ['*nods.* Evening.', 'Welcome.'], familiar: ['{name}, again.'] },
      insult: ['Noted.', 'Charming.', 'Lovely.'],
      insult_last: ['*sets the glass down.* Out.'],
      'ask_about:embassy': ['It was a hotel.'],
      farewell: ['Mind how you go.'],
    },
    deflect: ['Quite.', 'Hm.', 'Is that an order?', 'I will pretend you said something nice.'],
  } },
};
const player = () => ({ id: 'regress_parley_player', handle: 'Tester', current_zone: 'zone_regress_parley', _relations: new Map() });

export default async function regress({ check }) {
  const hintChance = HINT_CHANCE;
  _setHintChance(0);   // the exact-line checks below; hints get their own section
  // ── The parser ────────────────────────────────────────────────────────────
  let right = 0;
  const wrong = [];
  for (const [line, want] of TABLE) {
    // A small-talk topic only some people have ("nice place" to a dancer) keeps the
    // act it was before as baseAct, which everybody else answers.
    const pr = parse(line, { topics: TOPICS, names: ['Lowry', 'Regress'] });
    const got = pr.act;
    if (got === want || pr.baseAct === want) right++; else wrong.push(`${line} → ${got} (want ${want})`);
  }
  check(`the parser reads the table (${right}/${TABLE.length})`, wrong.length === 0, wrong.join('; '));
  check('a topic comes back with ask_about', parse('tell me about the hotel', { topics: TOPICS }).topic === 'embassy');
  check('a name is an address, not content', parse('lowry', { names: ['Lowry'] }).act === 'gibberish');
  check('a line is split into action and speech',
    JSON.stringify(splitLine('*nods.* Evening.')) === JSON.stringify({ act: 'nods.', say: 'Evening.' }));

  // ── A conversation ────────────────────────────────────────────────────────
  _resetTalks();
  _test.partners.clear();
  const p = player();
  const hi = answer(NPC, p, 'hello');
  check('a greeting gets a greeting', hi.key === 'greet' && ['nods.', ''].includes(hi.line.act), JSON.stringify(hi));
  check('…and you are now talking to them', _test.partners.get(p.id)?.npcId === NPC.id);

  const before = getRelation(p, NPC.id).warmth;
  const ins = answer(NPC, p, 'you are an idiot');
  check('an insult gets an insult answer', ins.key === 'insult');
  check('…and costs warmth', getRelation(p, NPC.id).warmth < before, `${before} → ${getRelation(p, NPC.id).warmth}`);
  check('…and makes them angry', npcMoodOf(NPC)?.m === 'angry', JSON.stringify(npcMoodOf(NPC)));

  const gib = answer(NPC, p, 'qwrtpz');
  check('gibberish gets a deflect', gib.key === 'deflect');
  check('a deflect moves nothing', getRelation(p, NPC.id).familiarity === 1);

  const said = new Set();
  let repeat = false;
  for (let i = 0; i < 3; i++) {
    const r = answer(NPC, p, 'the quantum potato manifesto');
    if (said.has(r.line.say)) repeat = true;
    said.add(r.line.say);
  }
  check('no deflect repeats while there are fresh ones', !repeat, [...said].join(' | '));

  check('a topic gets its own answer', answer(NPC, p, 'what was the embassy?').line.say === 'It was a hotel.');

  answer(NPC, p, 'moron');
  const third = answer(NPC, p, 'shut up');
  check('the third insult ends it', third.key === 'insult_last' && third.ended);
  check('…and they stop listening to unnamed lines', partnerOf(p) === null);
  check('the {name} token is filled', (answer(NPC, { ...player(), id: 'regress_parley_b', _relations: new Map([[NPC.id, { familiarity: 10, warmth: 40 }]]) }, 'hi').line.say) === 'Tester, again.');

  // ── The generic layer ─────────────────────────────────────────────────────
  const plain = { id: 'npc_regress_parley_plain', name: 'Dana Plain', zone_id: 'zone_regress_parley', flags: {} };
  const q = player();
  const nm = answer(plain, q, 'what is your name?');
  check('somebody with no lines still gives their name', nm?.generic && /Dana/.test(nm.line.say), JSON.stringify(nm));
  check('somebody called by what they are has no name to give',
    !/chrome/i.test(answer({ ...plain, id: 'npc_regress_parley_att', name: 'chrome attendant' }, q, 'what is your name?').line.say));
  check('…but says nothing to a line nobody could read', answer(plain, q, 'the quantum potato manifesto') === null);
  check('…unless it was said to their face', answer(plain, q, 'the quantum potato manifesto', { direct: true })?.key === 'deflect');
  // Lines by where they are: `<key>@<room>` first, by the authored room (an instanced copy counts as its template).
  const placed = { id: 'npc_regress_parley_place', name: 'Place Keeper', zone_id: 'zone_the_lattice', flags: { parley: {
    topics: { next: ['what now'] },
    react: { 'ask_about:next': ['Anywhere.'], 'ask_about:next@zone_the_lattice': ['The sign.'] } } } };
  check('a line for the room they are in beats the plain one', answer(placed, q, 'what now?').line.say === 'The sign.');
  check('…and anywhere else the plain one answers', answer({ ...placed, zone_id: 'zone_regress_parley' }, q, 'what now?').line.say === 'Anywhere.');
  // The In Between's attendant answers in every intro room, about the room he's in (plugins/prologue walks him along).
  const att = world.npcs.get('npc_attendant_inbetween');
  if (att) {
    const ask = (zone, line) => { _resetTalks(); return answer({ ...att, zone_id: zone }, q, line)?.line.say || ''; };
    const R = att.flags.parley.react;
    for (const z of ['zone_the_lattice', 'zone_the_broadcast', 'zone_the_collapse']) {
      check(`the attendant says what comes next in ${z}`, R[`ask_about:next@${z}`].includes(ask(z, 'what now?')), ask(z, 'what now?'));
    }
    check('…and in the In Between', R['ask_about:next'].includes(ask('zone_the_inbetween', 'what do i do?')));
    check('he knows the pipe in the Collapse', R['ask_about:pipe'].includes(ask('zone_the_collapse', 'what is the pipe?')));
    check('he has an onward node for the rooms past the In Between', !!att.dialogue_tree?.onward);
  }
  const barkeep = { ...plain, id: 'npc_regress_parley_bar', flags: { personality: 'bartender' } };
  check('a bartender answers a drinks order as a bartender', /menu|What'll/.test(answer(barkeep, q, 'can i get a beer').line.say));
  check('an own line beats the generic one', answer(NPC, player(), 'hello').generic === false);
  check("flags.parley false keeps somebody out of it", answer({ ...plain, flags: { parley: false } }, q, 'hello') === null);
  const acts = { 'who are you?': 'ask_name', 'what do you do?': 'ask_job', 'where are you from?': 'ask_origin',
    'heard anything?': 'ask_news', 'any advice?': 'ask_advice', 'i am new here': 'ask_advice' };
  const bad = Object.entries(acts).filter(([l, a]) => parse(l).act !== a).map(([l, a]) => `${l} → ${parse(l).act} (want ${a})`);
  check('the question acts are read', !bad.length, bad.join('; '));

  // ── Beats ─────────────────────────────────────────────────────────────────
  const teller = { id: 'npc_regress_parley_beat', name: 'Beat Teller', zone_id: 'zone_regress_parley', flags: { parley: {
    topics: { hotel: ['hotel'] },
    react: { 'ask_about:hotel': ['Just a hotel.'] },
    beats: [{ id: 'past', topic: 'hotel', tier: 'known', steps: ['One.', 'Two.', 'Three.'], warmth: 7 }],
  } } };
  const b = player(); b.id = 'regress_parley_beat'; b._flags = new Map();
  check('a beat stays shut to a stranger', answer(teller, b, 'tell me about the hotel').line.say === 'Just a hotel.');
  b._relations.set(teller.id, { familiarity: 5, warmth: 0 });
  b._flags.set(`parley_beat:${teller.id}:past`, '0');
  // A hydrated cache is written through setFlag; this player has no row, so keep it in RAM.
  delete b._flags;
  const told = ['tell me about the hotel', 'and the hotel?', 'what about the hotel?'].map((l) => answer(teller, b, l).line.say);
  check('…and opens once they know you, a step at a time', told.join(' ') === 'One. Two. Three.', told.join(' '));
  check('…then the ordinary answer comes back', answer(teller, b, 'the hotel?').line.say === 'Just a hotel.');
  const c2 = player(); c2.id = 'regress_parley_beat_2'; c2._relations.set(teller.id, { familiarity: 5, warmth: 0 });
  answer(teller, c2, 'the hotel?');
  check('"go on" carries on the story', answer(teller, c2, 'go on').line.say === 'Two.');
  check('the last step warmed them', getRelation(b, teller.id).warmth >= 7, JSON.stringify(getRelation(b, teller.id)));

  // ── In company ────────────────────────────────────────────────────────────
  _resetGossip(); _resetOverheard();
  const bar = { id: 'npc_regress_parley_bar2', name: 'Barry Keep', flags: { parley: {
    topics: { poker: ['poker'] }, defer: { poker: 'npc_regress_parley_deal' }, circle: ['npc_regress_parley_deal'],
    react: { greet: ['Evening.'], 'defer:poker': ['Ask {other}.'], gossip_rude: ['{other} says you were rude.'] },
  } } };
  const deal = { id: 'npc_regress_parley_deal', name: 'Dee Dealer', flags: { parley: {
    topics: { poker: ['poker'] }, circle: ['npc_regress_parley_bar2'],
    react: { 'ask_about:poker': ['Seat\'s open.'], overheard: ['I heard my name.'], insult: ['Noted.'] },
  } } };
  const room = [bar, deal];
  const t = player(); t.id = 'regress_parley_company';
  const talkTo = (to, l) => converse({ player: t, npc: to, text: l, room, direct: true });
  const h = talkTo(bar, 'who plays poker?');
  check('a topic left to somebody else gets "ask them"', h.out.key === 'defer' && h.out.line.say === 'Ask Dee.', JSON.stringify(h.out));
  check('…and they answer it', h.extra[0]?.npc === deal && h.extra[0].line.say === 'Seat\'s open.');
  check('…and the talk moves to them', h.partner === deal);
  const o = talkTo(bar, 'what do you make of dee?');
  check('somebody named while you talk chips in', o.extra.some((x) => x.npc === deal && x.key === 'overheard'));
  check('…but only once a minute', !talkTo(bar, 'dee again').extra.some((x) => x.key === 'overheard'));
  talkTo(deal, 'you are an idiot');
  _resetTalks();
  const g = talkTo(bar, 'hello');
  check('rudeness to one reaches their circle', g.out.key === 'gossip' && g.out.line.say === 'Dee says you were rude.', JSON.stringify(g.out));
  _resetTalks();
  check('…and is said once', talkTo(bar, 'hello').out.key !== 'gossip');
  check('a compliment is never handed off', talkTo(bar, 'poker is great').out.key !== 'defer');

  // ── Sport ─────────────────────────────────────────────────────────────────
  const prevLeague = banter.getLeague();
  banter.setLeague(makeLeague({
    teams: ['Yard Birds', 'Westside Warlords', 'Boomtown Bulldogs', 'Coldwater Crows', 'Basin Blue Birds'],
    sports: { 'Yard Birds': 'hockey', 'Westside Warlords': 'hockey', 'Boomtown Bulldogs': 'hockey', 'Coldwater Crows': 'baseball', 'Basin Blue Birds': 'baseball' },
    rivals: { 'Yard Birds': 'Westside Warlords', 'Westside Warlords': 'Yard Birds', 'Coldwater Crows': 'Basin Blue Birds', 'Basin Blue Birds': 'Coldwater Crows' },
  }));
  const m = (l) => sportsMention(parse(l).text);
  check('a club is heard by its nickname', m('the warlords are rubbish')?.team === 'Westside Warlords');
  check('two clubs called Birds stay apart', m('go yard birds')?.team === 'Yard Birds' && m('blue birds!')?.team === 'Basin Blue Birds');
  check('"did you see the game" is heard', m('did you see the game last night?')?.watch === true);
  check('a line about nothing sporty is not', m('nice weather today') === null);
  const fan = (id, club) => ({ id, name: `${id[0].toUpperCase()}${id.slice(1)} Fan`, flags: { sports_interest: 'fan', fav_team: club } });
  const birdman = fan('tobias', 'Yard Birds'), warman = fan('warren', 'Westside Warlords');
  const nobody = { id: 'nofan', name: 'Nora Nofan', flags: { sports_interest: 'none' } };
  check('somebody who does not care says so', sportsSituation(nobody, m('go yard birds')).sit === 'bored');
  check('a fan hears their own club', sportsSituation(birdman, m('go yard birds')).sit === 'own');
  check('…and their rival', sportsSituation(birdman, m('the warlords')).sit === 'rival');
  const spread = [0, 0, 0];
  for (let i = 0; i < 300; i++) spread[interestOf({ id: 'n' + i })]++;
  check('interest is spread: some care, some do not', spread.every((n) => n > 40), spread.join('/'));
  const sp = player(); sp.id = 'regress_parley_sport';
  const fanSays = answer(birdman, sp, 'how about those yard birds?', { direct: true });
  check('a fan answers their club with enthusiasm', fanSays?.key === 'sports:own' && npcMoodOf(birdman)?.m === 'happy', JSON.stringify(fanSays));
  _resetExchanges();
  let ex = null;
  for (let i = 0; i < 20 && !ex; i++) ex = exchangeFor(birdman, sportsSituation(birdman, m('the yard birds')), [warman], null);
  check('a rival fan in the room joins in', ex?.type === 'feud' && ex.turns.length >= 3, JSON.stringify(ex));
  check('…not somebody who does not care', !exchangeFor(birdman, sportsSituation(birdman, m('the yard birds')), [nobody], null));
  banter.setLeague(prevLeague);

  // ── Other people ──────────────────────────────────────────────────────────
  const ann = { id: 'npc_regress_ann', name: 'Annika Reggs', home_zone: 'z_home_a', flags: { parley: { knows: { npc_regress_ben: 'lover' } } } };
  const ben = { id: 'npc_regress_ben', name: 'Benedikt Torr', home_zone: 'z_home_b', flags: {} };
  const cal = { id: 'npc_regress_cal', name: 'Calloway Reggs', home_zone: 'z_home_a', flags: {} };
  const dot = { id: 'npc_regress_dot', name: 'Dorothea Plum', home_zone: 'z_home_d', flags: {} };
  for (const n of [ann, ben, cal, dot]) world.npcs.set(n.id, n);
  _resetNames();
  try {
    check('a name in a line is found', namedPerson(parse('do you know Benedikt?'), ann)?.id === ben.id);
    check('an authored partner is a lover, both ways', relationBetween(ann, ben) === 'lover' && relationBetween(ben, ann) === 'lover');
    check('one home and one surname is family', relationBetween(ann, cal) === 'family');
    check('nobody in common is a stranger', relationBetween(ann, dot) === 'stranger');
    const pp = player(); pp.id = 'regress_parley_people';
    const guarded = answer(ann, pp, 'do you know Benedikt?', { direct: true });
    check('a stranger asking about a partner gets the guarded answer', guarded?.key === 'person:lover' && !/Benedikt/.test(guarded.line.say), JSON.stringify(guarded));
  } finally { for (const n of [ann, ben, cal, dot]) world.npcs.delete(n.id); _resetNames(); }

  // ── Politics ──────────────────────────────────────────────────────────────
  const watcher = { id: 'npc_regress_lw', name: 'Wen Watch', flags: { politics: { side: 'lw', strength: 2 } } };
  const asc = { id: 'npc_regress_asc', name: 'Aster Pin', flags: { politics: { side: 'asc', strength: 3, open: true } } };
  const cold = { familiarity: 0, warmth: 0 }, warm = { familiarity: 60, warmth: 30 };
  check('the Long Watch is heard', politicsMention(parse('what about the long watch').text) === 'lw');
  check('a Watcher hushes a stranger', /hush|cover/.test(politicsLine(watcher, 'lw', { rel: cold }).sit));
  check('…and talks, quietly, to a friend', politicsLine(watcher, 'lw', { rel: warm }).sit === 'lw_own');
  check('…but not with an Ascendant in the room', politicsLine(watcher, 'lw', { rel: warm, room: [asc] }).sit === 'lw_not_here');
  check('an open Ascendant says so to anyone', politicsLine(asc, 'side', { rel: cold }).sit === 'asc_own');
  const sides = {};
  for (let i = 0; i < 500; i++) { const s = sideOf({ id: 'c' + i }).side; sides[s] = (sides[s] || 0) + 1; }
  check('the city leans Ascendant, some are quietly Watch', sides.asc > sides.lw && sides.lw > 50 && sides.none > 50, JSON.stringify(sides));
  check('Ascendant and Watch are opposed', opposed(asc, watcher) && !opposed(asc, asc));

  // ── Hints ─────────────────────────────────────────────────────────────────
  _setHintChance(1);
  _resetTalks();
  const hinter = { id: 'npc_regress_hint', name: 'Hal Hint', flags: { parley: { hints: ['*glances at the old photo behind the bar.*'], react: { greet: ['Evening.'] } } } };
  const hp = player(); hp.id = 'regress_parley_hint';
  const hs = [1, 2, 3].map(() => answer(hinter, hp, 'hello', { direct: true }));
  check('a hint rides on an answer now and then', hs.some((x) => x.line.act === 'glances at the old photo behind the bar.' && x.line.say.startsWith('Evening.')), JSON.stringify(hs));
  check('…no more than twice a conversation', hs.filter((x) => x.hinted).length <= 2);
  check('two actions never stack', withHint({ act: 'nods.', say: 'Hi.' }, '*waves.*', splitLine).act === 'nods.');
  // ── Small talk ────────────────────────────────────────────────────────────
  _setHintChance(0);
  _resetTalks();
  const SMALL = {
    "what's the weather like?": 'weather', 'should i bring an umbrella': 'weather', 'what time is it': 'time',
    'do you like music': 'music', 'what do you get up to after work': 'hobbies', 'how old are you': 'age',
    'tell me a joke': 'joke_request', "i'm so tired": 'me_tired', 'got any pets?': 'pets', 'how is work': 'work',
    'are you seeing anyone': 'partner', 'do you like spaghetti': 'do_you_like', 'have you ever been to the north': 'have_you_ever',
    'where do you live': 'rent', 'do you believe in god': 'religion', 'what scares you': 'fear', 'is it safe round here': 'safety',
  };
  const badSmall = Object.entries(SMALL).filter(([l, id]) => parse(l).small?.id !== id || parse(l).act !== 'small_talk').map(([l, id]) => `${l} → ${parse(l).act}/${parse(l).small?.id} (want ${id})`);
  check('small talk topics are read', !badSmall.length, badSmall.join('; '));
  check('the catch-all echoes what was asked, pronouns swapped', parse('do you like my hat').small?.thing === 'your hat', JSON.stringify(parse('do you like my hat').small));
  const chat = { id: 'npc_regress_parley_chat', name: 'Chat Plain', zone_id: 'zone_regress_parley', flags: {} };
  const cp = player();
  const w = answer(chat, cp, 'what is the weather like?');
  check('anybody makes small talk', w?.key === 'small:weather' && w.line.say, JSON.stringify(w));
  check('an opinion holds from one asking to the next',
    (() => { const a = answer(chat, cp, 'do you like music').key; _resetTalks(); return a === answer(chat, cp, 'do you like music').key; })());
  const dancer = { ...chat, id: 'npc_regress_parley_dancer', flags: { personality: 'stripper' } };
  check('a dancer has the club topics', answer(dancer, player(), 'is that your real name?')?.key === 'small:stage_name');
  check('…and somebody else answers the same words as what they were', answer(chat, player(), 'nice place')?.key === 'praise');
  const consort = { ...chat, id: 'npc_regress_parley_consort', flags: { consort: true } };
  check('a consort has the arrangement topics', answer(consort, player(), 'did you miss me?')?.key === 'small:missed_me');

  // ── Names ─────────────────────────────────────────────────────────────────
  _resetTalks();
  const INTROS = { "hi, i'm Dave": 'dave', 'my name is ace': 'ace', 'call me Ishmael': 'ishmael', "the name's bond": 'bond', "it's Dave": 'dave' };
  const badIntro = Object.entries(INTROS).filter(([l, n]) => parse(l, { me: 'Dave' }).intro !== n).map(([l, n]) => `${l} → ${parse(l, { me: 'Dave' }).intro} (want ${n})`);
  check('introductions are read', !badIntro.length, badIntro.join('; '));
  check("…and a feeling isn't a name", !parse("i'm tired", { me: 'Dave' }).intro && !parse('i am new here').intro && !parse('i am so lost').intro);
  const nameNpc = { id: 'npc_regress_parley_names', name: 'Nora Regress', zone_id: 'zone_regress_parley', flags: {} };
  const np = { ...player(), id: 'regress_parley_names', handle: 'Dave' };
  check("a stranger doesn't know your name", answer(nameNpc, np, 'what is my name?')?.key === 'ask_my_name_unknown');
  const gaveName = answer(nameNpc, np, 'Ace');
  check('…so you can answer with just a name', gaveName?.key === 'introduce' && gaveName.name === 'Ace', JSON.stringify(gaveName));
  const remembered = answer(nameNpc, np, 'do you remember me');
  check('…and they use it from then on', /Ace/.test(remembered?.line.say || ''), JSON.stringify(remembered));
  check('telling them a different one is noticed', answer(nameNpc, np, 'call me Dave')?.key === 'introduce_other');
  const { fillName } = await import('./names.js');
  check('somebody who never heard your name addresses you without it',
    !/Tester/.test(fillName('{name}, again.', player(), { id: 'npc_regress_parley_nobody', flags: {} })));

  // Joining in: two of them on the rent, and you say what you think.
  {
    _resetTalks();
    const zid = 'zone_regress_parley_banter';
    const a = { id: 'npc_regress_bj_a', name: 'Ada Pell', zone_id: zid, flags: {} };
    const b = { id: 'npc_regress_bj_b', name: 'Bo Grint', zone_id: zid, flags: {} };
    world.npcs.set(a.id, a); world.npcs.set(b.id, b);
    world.zones.set(zid, { id: zid, npcs: new Set([a.id, b.id]), enemies: new Set(), players: new Set() });
    const said = ['"Did you get the letter?"', '"About the rent? Yeah. Forty more a month."', '"Something in the tunnel. Nobody is saying what."'];
    _banterTest.recent.set(zid, { participants: [a.id, b.id], topic: 'rent', lastSpeaker: b.id, said, at: Date.now() });
    const p = { ...player(), current_zone: zid };
    const on = joinBanter(p, 'the rent round here is a joke', zid);
    check('banter join: a line on their topic gets an answer from the one listening', on?.npc.id === a.id && !!on.out.line.say && !on.side, JSON.stringify(on?.out?.key));
    const yes = joinBanter(p, 'i agree with that', zid, { rand: () => 0 });
    check('banter join: agreeing goes to whoever spoke last, and the other one minds', yes?.npc.id === b.id && yes.side === 'with' && !!yes.sideLine, JSON.stringify(yes?.out?.key));
    const no = joinBanter(p, 'that is rubbish', zid);
    check('banter join: "rubbish" is a disagreement, not an insult', no?.side === 'against' && !/insult/.test(no.out.key), no?.out?.key);
    check('banter join: a word they used counts as on the topic', joinBanter(p, 'what tunnel?', zid)?.out?.small?.topic === 'rent');
    check('banter join: a near topic counts', joinBanter(p, 'money is tight for everyone', zid)?.npc.id === a.id);
    check('banter join: an unrelated line is left alone', joinBanter(p, 'do you like ghosts', zid) === null);
    check('banter join: a greeting is not an opinion', joinBanter(p, 'hello', zid) === null);

    // Sway: warmth by what they think of the rent and what they already think of you.
    // Bo (who spoke last) and Ada think differently about it, so backing one is crossing the other.
    a.flags.parley = { stance: { rent: 'flat' } };
    b.flags.parley = { stance: { rent: 'landlord' } };
    const inPool = (pool, line) => !!line && pool.some((l) => { const x = splitLine(l); return x.say === line.say && x.act === line.act; });
    const fresh = (relB, relA) => {
      const q = { ...player(), id: `regress_parley_sway_${Math.random()}`, current_zone: zid, _relations: new Map() };
      if (relB) q._relations.set(b.id, { familiarity: relB[0], warmth: relB[1], met_at: 1, last_seen_at: 1 });
      if (relA) q._relations.set(a.id, { familiarity: relA[0], warmth: relA[1], met_at: 1, last_seen_at: 1 });
      return q;
    };
    const s1 = joinBanter(fresh(), 'i agree', zid, { rand: () => 0 });
    check('sway: a stranger backing Bo warms Bo and cools Ada', s1.sway[b.id] === 2 && s1.sway[a.id] === -2, JSON.stringify(s1.sway));
    check('sway: and Ada says so', inPool(SIDED.annoyed, s1.sideLine), JSON.stringify(s1.sideLine));
    const s2 = joinBanter(fresh([25, 80]), 'no way', zid, { rand: () => 0 });
    check('sway: a close friend shrugs off a disagreement', s2.sway[b.id] === -1 && inPool(REPLY.against.warm, s2.out.line), JSON.stringify([s2.sway, s2.out.line]));
    const s3 = joinBanter(fresh([5, -70]), 'no way', zid, { rand: () => 0 });
    check('sway: somebody hostile takes it hard, and says so coldly', s3.sway[b.id] === -4 && inPool(REPLY.against.cold, s3.out.line), JSON.stringify([s3.sway, s3.out.line]));
    const s4 = joinBanter(fresh([5, -70]), 'you are right', zid, { rand: () => 0 });
    check('sway: agreeing barely thaws somebody hostile', s4.sway[b.id] === 1, JSON.stringify(s4.sway));
    a.flags.parley = { stance: { rent: 'landlord' } };
    const s5 = joinBanter(fresh(), 'i agree', zid, { rand: () => 0 });
    check('sway: when they think the same, both are pleased, the other at half', s5.sway[b.id] === 2 && s5.sway[a.id] === 1 && inPool(SIDED.pleased, s5.sideLine), JSON.stringify(s5.sway));
    const q6 = fresh(); joinBanter(q6, 'no way', zid);
    check('sway: it lands on the relationship', getRelation(q6, b.id).warmth === -2 && getRelation(q6, a.id).warmth === -1, JSON.stringify([getRelation(q6, b.id), getRelation(q6, a.id)]));
    delete a.flags.parley; delete b.flags.parley;
    _banterTest.recent.delete(zid);
    check('banter join: nothing to join once they have stopped', joinBanter(p, 'the rent round here is a joke', zid) === null);
    check('banter join: the side-taking lines have no em dash', [...Object.values(SIDED), ...Object.values(REPLY).flatMap(Object.values)].flat().every((l) => !/[—–]/.test(l)));
    world.npcs.delete(a.id); world.npcs.delete(b.id); world.zones.delete(zid);
    _resetTalks();
  }
  _setHintChance(hintChance);
}
