// scripts/content/echelon-crew.mjs: the five people who work the Echelon, and lunch.
//
//   node scripts/content/echelon-crew.mjs           write content/npcs/npc_echelon_*.json and the two meals
//   node scripts/content/echelon-crew.mjs --check   nothing written: everywhere they stand can be stood in and walked to,
//                                                   there's somebody up at every hour, and nobody shares a bunk
//
// What they do is data (`flags.ship_crew`, read by plugins/yacht/crew.js), so a round, a spot or a word is changed here.
// Ines Thorbeck, who flies for the ship, is her own file and isn't one of these.
//
// Spots are { stand } where whoever works a piece stands, { at, along?, side? } half a metre off its front or back,
// { sit, seat? }, or { xy, face }. `doing` finishes "Oskar Lund is …" in the room text.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonicalJson } from './lib.mjs';
import { withDoorways, roomLayout, layRows, roomPath } from '../../client/shared/room-layout.js';
import { zoneSpecOf, buildingGraph, buildingLayout, roomOpenings } from '../../client/shared/building-graph.js';
import { placeOf } from '../../plugins/yacht/spots.js';
import { workingAt, blockRange, DAY_KEYS } from '../../client/shared/work-schedule.js';
import { ACTOR_CLIPS, ACTOR_ROOM_CLIPS } from '../../client/game/js/panels/actor3d.js';

const C = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../content'), CHECK = process.argv.includes('--check');
const CLIPS = new Set([...ACTOR_CLIPS, ...ACTOR_ROOM_CLIPS].map((c) => c.name));
const Z = (k) => `zone_echelon_${k}`, F = (k) => `furn_echelon_${k}`;
const read = (dir, f) => JSON.parse(fs.readFileSync(path.join(C, dir, f), 'utf8'));

// The ordinary working graph, with home in place of a night out: there's nowhere to go when you live aboard.
const act = (action_type, next) => ({ type: 'action', action_type, next });
const GRAPH = { _start: 'start', nodes: {
  start: { type: 'start', next: 'check_work' },
  check_work: { type: 'action', action_type: 'CHECK_VENDOR_WORK', goToWork: 'go_to_work', offWork: 'off_home_check', endShift: 'go_home', haveLife: 'go_home' },
  go_to_work: act('GO_TO_WORK', 'work_wait'), work_wait: { type: 'wait', seconds: 60, next: 'player_check' },
  player_check: { type: 'condition', condition_type: 'PLAYER_IN_ZONE', ifTrue: 'work_say', ifFalse: 'check_work' },
  work_say: act('VENDOR_CHITCHAT', 'check_work'),
  off_home_check: { type: 'condition', condition_type: 'AT_HOME', ifTrue: 'home_idle', ifFalse: 'go_home' },
  home_idle: act('AT_HOME_LIFE', 'check_work'), go_home: act('GO_HOME', 'check_work'),
} };
const daily = (...blocks) => Object.fromEntries(DAY_KEYS.map((d) => [d, blocks.map(([from, to]) => ({ from, to }))]));
const q = (...lines) => lines.map((l) => (/^[a-z]/.test(l) ? l : `"${l}"`));
// a question and its answer, with a way back
const talk = (first, known, familiar, asks, bye) => ({
  root: { text: `"${known}"`, text_by_relation: { first, known: `"${known}"`, familiar: `"${familiar}"` }, options: [...asks.map(([label], i) => ({ label, next: `ask_${i + 1}` })), { label: "I'll let you get on.", next: 'bye' }] },
  ...Object.fromEntries(asks.map(([, text], i) => [`ask_${i + 1}`, { text, options: [{ label: 'Something else.', next: 'root' }, { label: 'Thanks.', next: 'bye' }] }])),
  bye: { text: `"${bye}"`, options: [] },
});
const TOPICS = {
  owner: ['cyd', 'owner', 'boss'], ship: ['echelon', 'ship', 'boat', 'yacht'], engines: ['engine', 'engines', 'engine room', 'generator', 'turbine', 'power'],
  steering: ['steer', 'helm', 'wheel', 'drive', 'bridge', 'con'], food: ['food', 'lunch', 'dinner', 'supper', 'eat', 'hungry', 'galley'], drink: ['drink', 'drinks', 'bar', 'wine', 'beer'],
  visitors: ['visit', 'visitor', 'visitors', 'open house', 'look round', 'tour'], weather: ['weather', 'storm', 'sea', 'waves', 'rain'], crew: ['crew', 'you all', 'captain', 'steward', 'chef', 'engineer', 'deckhand'],
};
const NAMES = { captain: 'Beatriz Solano', engineer: 'Oskar Lund', steward: 'Dewi Haldane', chef: 'Linh Tran', deckhand: 'Wim Sorrell' };
const BLACK_POLO = ['a black polo shirt with ECHELON across the back in white', 'black shorts', 'white deck shoes'];

const CREW = {
  captain: {
    sex: 'female', trade: 'office', bunk: 'crew_bunk_3', does: 'bridge', post: 'bridge', shift: [[6, 18]],
    description: "A broad woman in her fifties with cropped grey hair and a tan that stops at her collar. Her black uniform shirt is pressed, with four brass bars on each shoulder. She stands with her feet apart and a mug of coffee in one hand, and she looks out of the windows more than she looks at you.",
    own: ['a navy fleece with the zip done up', 'a white T-shirt', 'grey jeans and canvas shoes'],
    work: ['a pressed black uniform shirt with four brass bars on each shoulder', 'black trousers with a crease in them', 'black deck shoes'],
    rounds: [{ from: 9, to: 10, zone: Z('sky'), unless: 'underway' }, { from: 12, to: 13, zone: Z('crew'), unless: 'underway' }, { from: 15, to: 16, zone: Z('foredeck'), unless: 'underway' }],
    spots: {
      bridge: [
        { when: 'conn', stand: F('bridge_helm'), clip: 'idleWatch', doing: 'at the wheel' },
        { sit: F('bridge_chair_starboard'), clip: 'sitRest', doing: 'in the starboard pilot chair, watching the water' },
        { xy: [-2.35, 1.5], face: [-0.5, -0.87], clip: 'idleWatch', doing: 'looking out over the bow with a mug of coffee' },
        { xy: [1.5, 4.6], face: [-0.35, -0.94], clip: 'write', doing: 'filling in the log' },
      ],
      sky: [{ at: F('sky_chart'), clip: 'point', doing: 'going over a chart' }, { at: F('sky_books'), clip: 'reach', doing: 'looking something up in the pilot books' }],
      crew: [{ sit: F('crew_chair_1'), clip: 'sitEat', doing: 'having lunch' }],
      foredeck: [{ xy: [0.9, 5.2], face: [0, -1], clip: 'idleBehind', doing: 'checking over the foredeck' }, { xy: [-0.8, 3.4], face: [-0.7, -0.7], clip: 'idleLook', doing: 'having a look at the anchor' }],
    },
    chitchat: q('We draw two and a half metres. You have to think about that in this harbour.', "The barometer's dropping a bit.", 'Coffee, anyone?', 'marks something on the chart and rubs it out again.', 'checks the depth, and then checks it again.', "There's a barge coming out. I'll keep an eye on him."),
    talk: talk(`"Hello. Beatriz Solano, I'm the captain." She moves her coffee to the other hand to shake yours. "Have a look round. Just don't press anything, please."`, 'Hello again. What can I do for you?', 'Hey, good to see you. Come and look at this view.', [
      ['How do you steer her?', `"That wheel, and those two levers for the engines. The little one on the left pushes the bow sideways." She points at each one. "Turn early. She takes about five of her own lengths to stop."`],
      ['Could I have a go?', `"That's up to Cyd. If he gives you the con, then sure, just take the wheel and I'll get out of the way."`],
      ['Where do you usually take her?', `"Round the Basin, mostly. Cyd likes going out in the evening. We don't go far, there's not much out there to go to."`],
      ['What are the crew like?', `"They're good. Oskar's in the engine room, Dewi runs the inside, Linh cooks and Wim does the decks and the nights. Ines flies the helicopter."`],
    ], 'Okay. Mind the step on your way out.'),
    parley: {
      topics: { ...TOPICS, coffee: ['coffee', 'mug'], stopping: ['stop', 'brake', 'crash', 'aground'] },
      react: {
        ask_name: ["Beatriz. I'm the captain."], ask_job: ["I'm the captain. I drive the boat."], ask_feeling: ['Fine, thanks. Quiet day.'], ask_origin: ['All over. My dad was on the ferries.'], ask_news: ["Nothing much. There's some weather coming, maybe."],
        'ask_about:owner': ["Cyd's good to work for. He asks before he touches anything, too."], 'ask_about:ship': ['She\'s 55 metres and she handles really well, for her size.'], 'ask_about:engines': ["Ask Oskar, he's down below. I just ring and he starts them."],
        'ask_about:steering': ["Take the wheel, if Cyd's given you the con. I'll stand here and worry."], 'ask_about:stopping': ['About five lengths from full speed. So you start early.'], 'ask_about:food': ["Linh's doing something for lunch. It'll be good."],
        'ask_about:weather': ["It's all right out there. If it gets rough we'll stay in."], 'ask_about:visitors': ['Yes, look round, please. Not the engine room, though.'], 'ask_about:crew': ["They're a good crew. I'm lucky."], 'ask_about:coffee': ["There's more in the galley. Ask Linh nicely."],
        greet: { stranger: ['Hello.', 'Hi there. Welcome to the bridge.'], familiar: ['Hey, you.', 'Hi! Come on in.'], hostile: ['What do you want?'] }, farewell: ['See you.', 'Take care.'], thank: ["You're welcome."], praise: ["Thank you. That's nice of you."], flirt: ["*laughs.* I'm working."], joke: ['*laughs into her coffee.*'], insult: ['Off my bridge, please.'], threaten: ['Try it and I\'ll have you put ashore.'], apologise: ["It's fine. Forget it."],
      },
      deflect: ["Sorry, I couldn't tell you.", 'No idea. Ask Dewi, he knows everything.'],
    },
  },
  engineer: {
    sex: 'male', trade: 'mechanic', bunk: 'crew_bunk_1', does: 'engines', post: 'control', shift: [[8, 20]],
    description: "A long, stooped man of about forty with a fair beard and a pair of ear defenders pushed up off his ears. His black coveralls are rolled to the elbow, with a rag in one pocket and a torch in the other. There's grease on both arms. He talks a bit too loud, even when the engines are off.",
    own: ['a green wool jumper with a hole in the elbow', 'a grey T-shirt', 'brown cord trousers and thick socks'],
    work: ['black coveralls rolled to the elbow, ECHELON on the chest in white', 'a black T-shirt', 'steel-toed boots'],
    rounds: [{ from: 10, to: 11, zone: Z('plates') }, { from: 13, to: 14, zone: Z('crew') }, { from: 15, to: 16, zone: Z('engine') }, { from: 17, to: 18, zone: Z('plates') }],
    spots: {
      control: [
        { at: F('control_board'), clip: 'machineLook', doing: 'watching the gauges on the board' },
        { sit: F('control_chair'), clip: 'sitRead', doing: 'reading back through the engine log' },
        { at: F('control_locker'), clip: 'rummage', doing: 'looking for a spanner in the tool locker' },
        { at: F('control_board'), along: 0.55, clip: 'machine', doing: 'tightening something under the board' },
      ],
      plates: [
        { xy: [1.35, 5], face: [1, 0], clip: 'machine', doing: 'working on the port engine' },
        { at: F('plates_gen_one'), clip: 'machineLook', doing: 'listening to number one generator' },
        { at: F('plates_pumps_bilge'), clip: 'machine', doing: 'cleaning a filter at the bilge pumps' },
        { xy: [-1.35, 5.4], face: [-1, 0], clip: 'machineLook', doing: 'checking the starboard engine for leaks' },
      ],
      engine: [{ xy: [3.7, 8.4], face: [1, 0.4], clip: 'machineLook', doing: 'reading the meters on the junction box' }, { xy: [3.9, 4.6], face: [-1, 0], clip: 'idleLook', doing: 'looking up at the plant' }],
      crew: [{ sit: F('crew_chair_2'), clip: 'sitEat', doing: 'having lunch' }],
    },
    chitchat: q('Number two sounds a bit rough today.', 'Has anybody had my 13 mil spanner?', "That's running nice and cool.", 'wipes his hands on a rag that makes them worse.', 'taps a gauge with one finger and waits.', 'It gets to 35 degrees down here in summer.'),
    talk: talk(`"Hi! Oskar." He holds out a hand, looks at it, and gives you his elbow instead. "Sorry about the noise. You get used to it."`, 'Hi again. Mind your head.', "Hey! Come in, come in. It's all behaving today.", [
      ['How do you start the engines?', `"You need a generator going first. Then press start for each engine on the board there, or just type it: engine start both. Twenty seconds and they're ready."`],
      ['What happens if one stops?', `"She goes on with the other one, only slower. If they both go we drop the anchor. If it's tripped you have to reset it before it'll start."`],
      ['What does it all run on?', `"That big black thing in the middle makes the steam. The turbines run off that, and so do the two generators." He shrugs. "It was here before I was. It's never stopped yet."`],
      ['Do you like it down here?', `"Yeah, I do. It's warm, nobody bothers me, and Linh sends food down."`],
    ], 'Okay, bye! Hold on to the rail.'),
    parley: {
      topics: { ...TOPICS, noise: ['noise', 'loud', 'ears'], plant: ['plant', 'steam', 'core', 'black thing', 'fuel'] },
      react: {
        ask_name: ['Oskar. Oskar Lund.'], ask_job: ["I'm the engineer. If it spins, it's mine."], ask_feeling: ['Good! Bit deaf.'], ask_origin: ['Up north. Fishing boats, to start with.'], ask_news: ["Nothing's broken. That's news, down here."],
        'ask_about:owner': ["Cyd comes down sometimes and asks how it all works. He listens, too."], 'ask_about:ship': ["She's well built. You can get at everything."], 'ask_about:engines': ['Two mains and two generators. Start a generator first, then the mains.'], 'ask_about:steering': ["I don't do steering. That's Beatriz."],
        'ask_about:food': ['Linh does a really good soup.'], 'ask_about:noise': ["What? *lifts one ear defender.* Oh. Yeah, it's loud."], 'ask_about:plant': ["It makes steam. Don't touch it, it's hot."], 'ask_about:crew': ["They're all right. Wim borrows my tools."], 'ask_about:weather': ["Couldn't tell you. I haven't got a window."], 'ask_about:visitors': ["You're not really supposed to be down here. It's fine, just don't press the red ones."],
        greet: { stranger: ['Hi!', 'Hello! Watch your step.'], familiar: ['Hey, good to see you!'], hostile: ["I'm busy."] }, farewell: ['Bye!', 'See you later.'], thank: ['No problem.'], praise: ['Ah, thanks!'], flirt: ["*goes red.* I'm covered in grease."], joke: ['*laughs, too loud.*'], insult: ["What? I can't hear you."], threaten: ['Hey. Come on. No.'], apologise: ["Don't worry about it."],
      },
      deflect: ['Sorry, what?', "Don't know, sorry. I'm mostly down here."],
    },
  },
  steward: {
    sex: 'male', trade: 'server', bunk: 'crew_bunk_2', does: 'house', post: 'saloon', shift: [[9, 21]],
    description: "A slim, neat man in a black waistcoat with brass buttons, his dark hair combed flat and small round glasses on his nose. There's a clean white cloth folded over his arm. He notices an empty glass from right across a room, and he's usually on his way over before you've put it down.",
    own: ['a mustard cardigan', 'a white shirt open at the neck', 'black trousers and slippers'],
    work: ['a black waistcoat with brass buttons', 'a white shirt with a black tie', 'black trousers and polished black shoes'],
    rounds: [{ from: 10, to: 11, zone: Z('stern') }, { from: 12, to: 13, zone: Z('dining') }, { from: 15, to: 16, zone: Z('sundeck') }, { from: 18, to: 19, zone: Z('dining') }],
    spots: {
      saloon: [
        { at: F('saloon_bar'), side: 'behind', clip: 'polish', doing: 'polishing glasses behind the bar' },
        { at: F('saloon_bar'), side: 'behind', along: 0.8, clip: 'wipe', doing: 'wiping down the bar' },
        { xy: [-1.05, 2.4], face: [-1, 0.2], clip: 'tidy', doing: 'straightening the cushions' },
        { at: F('saloon_bar'), side: 'behind', along: -0.7, clip: 'pour', doing: 'mixing something behind the bar' },
      ],
      stern: [{ at: F('stern_humidor'), clip: 'tidy', doing: 'filling up the humidor' }, { xy: [-1.25, 2.9], face: [-0.7, -0.7], clip: 'tidy', doing: 'tidying the magazines' }],
      dining: [{ xy: [-0.8, 3.25], face: [0, -1], clip: 'counter', doing: 'laying the table' }, { at: F('dining_sideboard'), clip: 'counter', doing: 'counting out the cutlery' }, { xy: [0.8, 3.25], face: [0, -1], clip: 'counter', doing: 'laying the table' }],
      sundeck: [{ at: F('sundeck_bar'), side: 'behind', clip: 'wipe', doing: 'wiping down the sun deck bar' }, { xy: [-1.5, 3], face: [-1, 0.3], clip: 'tidy', doing: 'folding towels on the loungers' }],
      foyer: [{ xy: [1.3, 5.2], face: [-0.3, -0.95], clip: 'idleClasp', doing: 'seeing who\'s come aboard' }],
      side_starboard: [{ xy: [0.05, 5.6], face: [1, 0], clip: 'wash', doing: 'seeing to the lines' }],
    },
    chitchat: q('Can I get anybody anything?', "If you're putting that down, there's a coaster just there.", 'holds a glass up to the light and starts on it again.', "Lunch is at one. It's in the lift in the dining room.", 'moves a cushion about an inch.', "It's lovely up on the sun deck today, if you haven't been up."),
    talk: talk(`"Hi, welcome aboard. I'm Dewi." He takes the cloth off his arm and folds it again. "Can I get you a drink? Sit anywhere you like."`, 'Hello again! What can I get you?', 'There you are! Your usual seat\'s free.', [
      ["What's there to see?", `"The sun deck, definitely. It's up the stairs and right at the top, there's a jacuzzi. And the back lounge has a piano, if you play."`],
      ['Is there anything to eat?', `"Linh sends lunch up at one and supper at seven. It comes up in the lift in the dining room. Just help yourself."`],
      ['Where am I allowed to go?', `"Anywhere on these decks, really. Not down below or the bridge, unless Cyd's said so. The doors won't open anyway."`],
      ["What's Cyd like?", `"He's lovely. He's a bit private. If you see him, just say hello, he doesn't bite."`],
    ], 'Enjoy yourself. Shout if you need anything.'),
    parley: {
      topics: { ...TOPICS, piano: ['piano', 'music'], jacuzzi: ['jacuzzi', 'hot tub', 'swim', 'sun deck'], bathroom: ['toilet', 'bathroom', 'loo'] },
      react: {
        ask_name: ["I'm Dewi."], ask_job: ["I'm the steward. Drinks, beds, flowers, all that."], ask_feeling: ["I'm very well, thank you. How are you?"], ask_origin: ['Coldwater. I used to work at the Embassy.'], ask_news: ["We've had a few visitors, which is nice."],
        'ask_about:owner': ["He's lovely, honestly. He likes his privacy."], 'ask_about:ship': ["She's beautiful, isn't she? There's a lot of brass to polish."], 'ask_about:engines': ["No idea. Oskar does that."], 'ask_about:steering': ['Not me! Ask Beatriz.'], 'ask_about:food': ["Lunch is at one and supper's at seven. It comes up in the lift."],
        'ask_about:drink': ['Of course. Help yourself to the bar, everybody does.'], 'ask_about:visitors': ["Go anywhere you like on these decks. If a door won't open, it's not for you, sorry."], 'ask_about:crew': ["We get on. You've got to, there's one table."], 'ask_about:weather': ["If it gets rough I put the glasses away first."], 'ask_about:piano': ["Play it, please. Nobody ever does."], 'ask_about:jacuzzi': ["It's right at the top. There are towels up there."], 'ask_about:bathroom': ['There\'s one through the back lounge. Mind the step.'],
        greet: { stranger: ['Hello! Welcome aboard.', 'Hi! Can I get you anything?'], familiar: ["Hello, you! It's good to see you."], hostile: ['Can I help you?'] }, farewell: ['Bye! Come back soon.', 'Safe trip.'], thank: ["You're very welcome."], praise: ["Oh, that's kind. Thank you."], flirt: ["*smiles.* You're very sweet."], joke: ['*laughs.* I\'m telling Linh that one.'], insult: ["Well, that's not very nice."], threaten: ["I'd like you to leave, please."], apologise: ["Don't be silly, it's fine."],
      },
      deflect: ["I'm not sure, sorry. I can find out.", "Sorry, I don't know."],
    },
  },
  chef: {
    sex: 'female', trade: 'cook', bunk: 'crew_bunk_3', top: true, does: 'galley', post: 'galley', shift: [[5, 14], [16, 20]],
    description: "A small, quick woman with her black hair tied up under a black cap and her chef's jacket buttoned to the neck. An old burn scar runs across the back of her left hand. She tastes everything twice, and she gets round the galley without ever looking where she's putting her feet.",
    own: ['a baggy red sweatshirt', 'a black vest top', 'striped cotton trousers and flip-flops'],
    work: ["a white chef's jacket with black buttons, done up to the neck", 'a black cap', 'black trousers and black clogs'],
    serves: { into: F('dining_lift'), meals: [{ hour: 13, item: 'item_echelon_lunch', plates: 3, line: "Lunch is up. It's in the lift in the dining room." }, { hour: 19, item: 'item_echelon_supper', plates: 3, line: "Supper's in the lift. Come and get it while it's hot." }] },
    rounds: [],
    spots: {
      galley: [
        { at: F('galley_range'), clip: 'stir', doing: 'stirring a pan on the range' },
        { at: F('galley_counter_1'), clip: 'prep', doing: 'chopping herbs at the prep counter' },
        { at: F('galley_fridge'), clip: 'fridgeLook', doing: 'looking for something in the fridge' },
        { at: F('galley_range'), along: 0.2, clip: 'stir', doing: 'tasting the sauce' },
        { at: F('galley_sink'), clip: 'wash', doing: 'washing up' },
        { at: F('galley_counter_3'), clip: 'counter', doing: 'plating up at the pass' },
      ],
    },
    chitchat: q('Who moved my knife?', "Don't lean on that, it's hot.", 'tastes the sauce, adds salt, and tastes it again.', "If you're standing there you can peel something.", 'We need more lemons.', 'shuts the fridge with her hip.'),
    talk: talk(`"Hi. Linh. Don't stand there, you'll get burnt." She moves you half a step to the left with one elbow. "There. Are you hungry?"`, "Hi again. Hungry?", "Hey! Sit down, try this.", [
      ["What's for lunch?", `"Sea bass, if the boats got any. Something else if they didn't. It goes up at one."`],
      ['How does the lift work?', `"You put the plate in, you press send, and it goes up to the dining room. Whatever's up there comes down. It's mostly dirty plates."`],
      ['Is it hard to cook on a boat?', `"Only when she's moving. There are rails on the range so the pans don't slide. I don't do soup if it's rough."`],
      ['Who do you cook for?', `"Cyd, the crew, and whoever turns up. Oskar eats enough for three."`],
    ], 'Bye. Take a bread roll.'),
    parley: {
      topics: { ...TOPICS, lift: ['lift', 'dumbwaiter', 'hatch'], fish: ['fish', 'bass', 'sea bass'], knife: ['knife', 'knives'] },
      react: {
        ask_name: ['Linh.'], ask_job: ["I'm the chef."], ask_feeling: ['Busy.'], ask_origin: ["My mum had a noodle shop by the docks."], ask_news: ["Lemons have gone up again."],
        'ask_about:owner': ["Cyd eats anything. He says thank you, too."], 'ask_about:ship': ["It's a good galley. Small, but good."], 'ask_about:engines': ["That's Oskar. Take him a sandwich if you're going down."], 'ask_about:steering': ["Ask Beatriz. Tell her to go gently, I've got pans on."], 'ask_about:food': ["Lunch at one, supper at seven. If you're hungry now, have some bread."],
        'ask_about:drink': ["Dewi does drinks. I do coffee."], 'ask_about:lift': ['Put it in and press send. Easy.'], 'ask_about:fish': ["It came in this morning. It's good."], 'ask_about:knife': ["Don't touch my knives."], 'ask_about:crew': ["They're nice. They eat a lot."], 'ask_about:weather': ["If it's rough you're all getting sandwiches."], 'ask_about:visitors': ['How many? I need to know how much to cook.'],
        greet: { stranger: ['Hi. Mind the pan.', 'Hello.'], familiar: ['Hey! Are you hungry?'], hostile: ["Out of my galley, please."] }, farewell: ['Bye.', 'See you at lunch.'], thank: ["You're welcome."], praise: ['*nearly smiles.* Good. Have some more.'], flirt: ["I'm holding a knife."], joke: ['*snorts.*'], insult: ['No lunch for you.'], threaten: ["Get out. I'm serious."], apologise: ['Fine. Pass me that bowl.'],
      },
      deflect: ["I don't know. I just cook.", 'No idea, sorry.'],
    },
  },
  deckhand: {
    sex: 'male', trade: 'dock', bunk: 'crew_bunk_1', top: true, does: 'deck', post: 'bridge', shift: [[18, 6]],
    description: "A big lad in his twenties with a sunburnt nose and sandy curls, in a black polo shirt with ECHELON across the back. His hands are rough from the ropes. He has a radio clipped to his shorts and half a sandwich on the go, and he looks pleased that somebody's come to talk to him.",
    own: ['a faded blue hoodie', 'a white T-shirt', 'grey joggers and bare feet'],
    work: BLACK_POLO,
    rounds: [{ from: 20, to: 21, zone: Z('foredeck'), unless: 'underway' }, { from: 23, to: 24, zone: Z('helipad'), unless: 'underway' }, { from: 2, to: 3, zone: Z('beach'), unless: 'underway' }, { from: 4, to: 5, zone: Z('foredeck'), unless: 'underway' }],
    spots: {
      bridge: [
        { when: 'conn', stand: F('bridge_helm'), clip: 'idleWatch', doing: 'at the wheel' },
        { sit: F('bridge_chair_port'), clip: 'sitEat', doing: 'in the port pilot chair, eating a sandwich' },
        { xy: [2.35, 1.5], face: [0.5, -0.87], clip: 'idleWatch', doing: 'looking out at the lights on the shore' },
        { sit: F('bridge_chair_port'), clip: 'sitPhone', doing: 'in the port pilot chair, looking at his phone' },
      ],
      foredeck: [{ xy: [-0.7, 6.6], face: [-0.8, 0.6], clip: 'tidy', doing: 'coiling a rope' }, { xy: [0.8, 4.4], face: [0.5, -0.8], clip: 'wipe', doing: 'wiping the salt off the rail' }],
      helipad: [{ at: F('helipad_fuel'), clip: 'machineLook', doing: 'checking the fuel bowser' }, { xy: [-3.4, 12.5], face: [1, 0], clip: 'guardScan', doing: 'walking round the pad with a torch' }],
      beach: [{ at: F('beach_rack'), clip: 'tidy', doing: 'putting the paddleboards away' }, { at: F('beach_towels'), clip: 'tidy', doing: 'folding towels' }],
      side_starboard: [{ xy: [0.05, 5.6], face: [1, 0], clip: 'wash', doing: 'seeing to the lines' }],
    },
    chitchat: q("It's quiet out there tonight.", "Anybody want the other half of this?", 'yawns so hard his jaw clicks.', 'shines his torch out of the window at nothing much.', 'I saw a seal earlier. I think it was a seal.', 'checks the lines are still tight.'),
    talk: talk(`"Oh, hi! I'm Wim. I do the decks." He puts the sandwich behind his back. "And the nights. It's mostly nights."`, 'Hey, you\'re back!', "Hey! Great, sit down, I've got crisps.", [
      ['What do you do all night?', `"I watch the bridge, and I walk round and check nothing's come loose. If a line goes slack I tighten it. That's about it, really."`],
      ['How do you tie her up?', `"The captain brings her alongside, I drop the line over the post and pull it tight. Then the gangway goes down. It's easy if she comes in slow."`],
      ['Do you get to steer?', `"At night, yeah, if nobody else has the wheel. Beatriz taught me. I'm not allowed to do the parking."`],
      ['Is it a good job?', `"It's the best job I've had. I used to be on the fish."`],
    ], 'See you! Mind the ropes.'),
    parley: {
      topics: { ...TOPICS, ropes: ['rope', 'ropes', 'line', 'lines', 'tie'], seal: ['seal', 'animal', 'fish'], nights: ['night', 'nights', 'sleep', 'tired'] },
      react: {
        ask_name: ["I'm Wim!"], ask_job: ["I'm the deckhand. Ropes and that."], ask_feeling: ['Good, yeah! Bit tired.'], ask_origin: ['Coldwater, down by the docks.'], ask_news: ['I saw a seal. Probably.'],
        'ask_about:owner': ["Cyd's great. He learned my name on the first day."], 'ask_about:ship': ["She's massive, isn't she? I still get lost."], 'ask_about:engines': ["That's Oskar's. He gets funny about his spanners."], 'ask_about:steering': ["I do nights. It's mostly going in a straight line."], 'ask_about:food': ["Linh leaves me a plate. She's the best."], 'ask_about:ropes': ["Don't stand in the loop. That's the main thing."],
        'ask_about:seal': ["It had a face. I'm nearly sure it was a seal."], 'ask_about:nights': ['I sleep in the day. You get used to it.'], 'ask_about:crew': ["They're all really nice to me."], 'ask_about:weather': ["I like it when it's rough. Don't tell Linh."], 'ask_about:visitors': ['Yeah, have a look round! The top deck\'s the best.'],
        greet: { stranger: ['Oh, hi!', 'Hello!'], familiar: ['Hey! You all right?'], hostile: ["Um. Hi."] }, farewell: ['See you!', 'Bye! Night.'], thank: ['No worries!'], praise: ['*goes pink.* Cheers.'], flirt: ['*drops the sandwich.*'], joke: ['*laughs for quite a long time.*'], insult: ["That's a bit mean."], threaten: ['Woah, okay. Hang on.'], apologise: ["It's all right."],
      },
      deflect: ["Dunno, sorry. Ask the captain?", "No idea, sorry!"],
    },
  },
};

// (`figure`: their clothes say trousers, and a woman's figure rolls a skirt unless it's told otherwise)
const npcOf = (key, c) => ({
  banter: [], behaviour_graph: GRAPH, chitchat: c.chitchat, description: c.description, dialogue_tree: c.talk, faction: null,
  flags: {
    bunk: F(c.bunk), clothing_layers: c.own, ...(c.sex === 'female' ? { figure: { text: true, bottoms: false } } : {}), no_outing: true, parley: { ...c.parley, circle: [...Object.keys(CREW).filter((k) => k !== key).map((k) => `npc_echelon_${k}`), 'npc_charter_echelon'], knows: Object.fromEntries(Object.keys(CREW).filter((k) => k !== key && key !== 'captain').map((k) => [`npc_echelon_${k}`, k === 'captain' ? 'boss' : 'friend'])) },
    ship_crew: { does: c.does, ...(c.top ? { top: true } : {}), rounds: c.rounds, ...(c.serves ? { serves: c.serves } : {}), spots: Object.fromEntries(Object.entries(c.spots).map(([k, v]) => [Z(k), v])) },
    trade: c.trade, work_layers: c.work,
  },
  home_activities: [], home_zone: Z('crew'), hp: 24, hp_max: 24, id: `npc_echelon_${key}`, name: NAMES[key], npc_type: 'npc', sex: c.sex, studio_zone_id: null, vendor_inventory: [], vendor_restock_rate: 1,
  vendor_schedule: daily(...c.shift), vendor_shop_name: null, vendor_stock_size: 10, wander_zones: [], wanders: 0, work_zone_id: Z(c.post),
});
const meal = (id, name, description, restore_hunger) => ({ description: null, flags: {}, id, name, tags: { consumable: true, description, restore_hp: 4, restore_hunger, stackable: true, well_fed: true }, type: 'consumable', value: 0, weight: 480 });
const ITEMS = [
  meal('item_echelon_lunch', 'plate of grilled sea bass', "A fillet of sea bass with the skin crisped up, on new potatoes with butter and dill. There's a wedge of lemon in a little muslin bag so you don't get the pips.", 38),
  meal('item_echelon_supper', 'plate of braised beef', "Beef that's been in the oven since lunchtime, with mash and dark gravy. The plate has the ship's name round the rim in small gold letters.", 42),
];

const want = new Map([...Object.entries(CREW).map(([k, c]) => [`npcs/npc_echelon_${k}.json`, npcOf(k, c)]), ...ITEMS.map((i) => [`items/${i.id}.json`, i])]);
const bad = [], say = (s) => bad.push(s);

// ── written as they're meant to be ──
let wrote = 0;
for (const [f, o] of want) {
  const p = path.join(C, f), s = canonicalJson(o), was = fs.existsSync(p) ? fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n') : null;
  if (was === s) continue;
  if (CHECK) say(`${f} isn't what this script writes: run it, or put the change here`); else { fs.writeFileSync(p, s); wrote++; }
}

// ── everywhere they're to be can be walked to and stood in ──
const mine = (dir) => fs.readdirSync(path.join(C, dir)).filter((f) => f.includes('echelon') && f.endsWith('.json')).map((f) => read(dir, f));
const zones = new Map(mine('zones').map((z) => [z.id, z])), rows = mine('furniture'), specOf = (z) => zoneSpecOf(zones, z, (i) => zones.get(i));
const ship = [...buildingGraph({ zones, maps: [read('maps', 'map_echelon.json')], specOf }).values()].find((b) => b.entry === Z('foyer')), plan = buildingLayout(ship, { zones, specOf });
const ways = new Map(); for (const c of mine('connections')) for (const [a, b] of [[c.a, c.b], [c.b, c.a]]) if (a && zones.has(b)) ways.set(a, [...(ways.get(a) || []), b]);
const aboard = new Set([Z('crew')]); for (const id of aboard) for (const t of ways.get(id) || []) if (zones.has(t) && t !== Z('exterior')) aboard.add(t);
let stands = 0;
for (const [key, c] of Object.entries(CREW)) {
  for (const id of [Z(c.post), ...c.rounds.map((r) => r.zone)]) {
    if (!aboard.has(id)) say(`${key}: can't get to ${id} without going ashore`);
    if (!c.spots[id.slice(13)]?.some((s) => !s.when)) say(`${key}: nothing to do in ${id}`);
  }
  if (!rows.some((r) => r.id === F(c.bunk) && r.zone_id === Z('crew'))) say(`${key}: no such bunk as ${c.bunk}`);
  for (const r of c.rounds) if (!workingAt(daily(...c.shift), 3, r.from) || r.to <= r.from) say(`${key}: the ${r.from}:00 round isn't in the shift`);
  for (const [k, list] of Object.entries(c.spots)) {
    const id = Z(k), S = withDoorways(specOf(zones.get(id)), roomOpenings(ship, plan, id)), L = roomLayout(S, layRows(rows.filter((r) => r.zone_id === id && r.object_type !== 'light'), S, {}).pieces);
    const at = list.map((s) => { const p = placeOf(s, L); if (!p) say(`${key}: nowhere to be ${s.doing} in ${k}`); if (s.clip && !CLIPS.has(s.clip)) say(`${key}: no clip called ${s.clip}`); return p; });
    at.forEach((p, i) => {
      if (!p) return; stands++;
      const s = list[i], q = at[(i + 1) % at.length], d = s.xy ? Math.hypot(p.at[0] - s.xy[0], p.at[1] - s.xy[1]) : 0;
      if (d > 0.35) say(`${key}: ${s.doing} in ${k} is moved ${d.toFixed(2)} m to ${p.at}`);
      if (q && q !== p && !s.stand && !list[(i + 1) % at.length].stand && !roomPath(L, p.at, q.at)) say(`${key}: can't walk from ${s.doing} to ${list[(i + 1) % at.length].doing} in ${k}`);
    });
  }
}
// ── somebody has the watch at every hour (a round of theirs waits while she's under way), and nobody's in anybody's bunk ──
for (let h = 0; h < 24; h++) if (!Object.values(CREW).some((c) => c.post === 'bridge' && c.rounds.every((r) => r.unless === 'underway') && workingAt(daily(...c.shift), 3, h))) say(`nobody has the bridge at ${h}:00`);
const bunks = Object.values(CREW).map((c) => c.bunk + (c.top ? ' top' : '')); if (new Set(bunks).size !== bunks.length) say('two of them share a bunk');
for (const [k, c] of Object.entries(CREW)) { const n = c.description.split(/\s+/).length; if (n > 65) say(`${k}: described in ${n} words`); for (const b of c.shift) if (blockRange({ from: b[0], to: b[1] }).from === b[1]) say(`${k}: an empty shift`); }
for (const i of ITEMS) if (i.tags.description.length > 300) say(`${i.id}: described in ${i.tags.description.length} characters`);

console.log(bad.length ? `echelon-crew: ${bad.length} wrong\n  ${bad.join('\n  ')}` : `echelon-crew: 5 people, ${stands} places to be, somebody on watch at every hour${CHECK ? '' : `; ${wrote} file(s) written`}`);
process.exit(bad.length ? 1 : 0);
