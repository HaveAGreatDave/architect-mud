// SLUM TALK: what somebody with no job says, and does, out in the slums (a zone whose `flags.district` is `slum`, or a
// camp). ai-behaviour.js pickChitchatLine asks `slumLines` before the personality's own pool, for a loafer
// (street-actors.js `loafs`) off the clock in the slums, and draws from it with pickFresh, so nobody repeats
// themselves until most of the rest has had a turn.
//
// A line in quotes is said; one without is something they do, which npc-acts.js turns into a gesture. House voice
// (docs/reference/house-voice.md, "How people talk"): what a normal person would say, short, flat, no speeches.
// Their habit is client/shared/slum-life.js's, the one GLASS shows (a bottle, the nod, the itch, the shakes), so what
// they say about it is what you can see them doing.
//
// What somebody says is a draw from: the general pool, the pool for the time of day, their habit's pool (often), and
// now and then one of the made-up lines (`built`), which put together a want, a lack and a complaint from short
// lists, so a camp you stand in for an hour doesn't run dry.

import { slumHabit } from '../../client/shared/slum-life.js';

// Anybody, any time.
const GENERAL = [
  '"Don\'t stand on the guy line. Everybody stands on the guy line."',
  '"You lost? Nobody comes down here on purpose."',
  '"Got a light? Got a cigarette to go with it?"',
  '"Soup kitchen opens at six. Get there at five."',
  '"I had a flat on Lever Lane once. Two rooms. A door that locked."',
  '"They moved us on from the Gate Road. Then they moved us on from here. Then they forgot."',
  '"Water\'s two credits a jug now. Used to be one."',
  '"Somebody had my boots off me last night. While I was in them, near enough."',
  '"Don\'t leave anything outside the tent. Don\'t leave anything inside it either."',
  '"I\'m not homeless. I\'ve got a tent. It\'s just not a home."',
  '"Job board had a card for a fish gutter. Forty people turned up."',
  '"I used to fix air handlers. Now I sit near one."',
  '"If you\'re selling, I\'m not buying. If you\'re buying, I\'m selling."',
  '"There\'s rats the size of dogs and dogs the size of rats. It evens out."',
  '"Every week somebody says they\'re clearing the camp. Every week nobody does."',
  '"I can see my old street through the Curtain. Some days I wish I couldn\'t."',
  '"You want to know where anything is, ask me. I\'ve got nothing but time."',
  '"I gave the bonesetter my last twenty. Arm still doesn\'t bend right."',
  '"Don\'t trust anybody down here who\'s smiling. Including me."',
  '"Wilmot at Bed Rock\'ll give you a bunk if you\'ve got eight credits. I\'ve got three."',
  '"Hestia feeds anybody. Don\'t call it charity in front of her."',
  '"Tent leaks on the left. I sleep on the right. Problem solved."',
  '"Had a dog. Somebody ate it. Not me. Probably not me."',
  '"I apply for everything. They take one look at the address."',
  '"You get used to the smell. Then you go up into town and realise you smell of it."',
  '"I\'m saving up. For what, I don\'t know yet."',
  '"My sister\'s in Halcyon Fields. She doesn\'t know I\'m down here. Keep it that way."',
  '"I was a welder. Good one. Hands shake now."',
  '"They say the Architect sees everything. Then it\'s seen this and done nothing."',
  '"Somebody\'s burning tyres again. You\'ll taste it for a week."',
  '"Don\'t sit there. That\'s Mags\'s spot. Mags is not a reasonable person."',
  '"I\'d sell you something but I already sold it."',
  '"Spare anything? Food, credits, a reason?"',
  '"The SPECTER lads come round counting heads. Never bring anything."',
  '"Cold gets in your knees first. Then it gets in your head."',
  '"I don\'t drink the standpipe water. I don\'t drink much water at all, if I\'m honest."',
  '"Somebody died in the tent next to mine last month. Took two days for anyone to notice."',
  '"You learn to sleep with one hand on your bag."',
  '"I keep my papers in a bag in a bag in a bag. Still got damp."',
  '"I\'m on the list for housing. Been on it four years. It\'s a long list."',
  '"Don\'t pity me. Give me a job or keep walking."',
  '"What I miss is a door. Just a door that\'s mine to shut."',
  '"Fish works might take people Tuesday. Might not. I\'ll go anyway."',
  '"I did a shift at the Slagworks once. Still coughing."',
  '"Kid in the blue tent can find you anything. Don\'t ask where from."',
  '"Rain\'s coming. You can hear the tarps tighten up."',
  '"I shaved this morning. In a puddle. Felt good, actually."',
  '"Nobody down here asks your name twice."',
  '"Watch your pockets by the drums. Warm hands are quick hands."',
  '"I talk to myself. At least somebody listens."',
  'pulls a blanket tighter round the shoulders and looks at nothing.',
  'counts a handful of coins, then counts them again.',
  'picks through a bin bag, keeps a crust, puts the rest back.',
  'rewraps a bandage on one hand with the other and their teeth.',
  'sits on an upturned crate and rubs both knees.',
  'tips a boot upside down and shakes out a stone.',
  'retapes a split in the tent canvas with whatever tape is left.',
  'stares at the Curtain like it might blink first.',
  'checks the same pocket three times.',
  'eats something out of a tin with two fingers.',
  'hangs a wet sock on a guy line and watches it not dry.',
  'nods at somebody passing who does not nod back.',
  'smooths out a job listing from the board and folds it into a pocket.',
  'spits, and looks at it, and moves along a bit.',
  'tightens the string on a shoe that has no laces left.',
  'drags a pallet over to keep a mattress off the mud.',
  'shares a cigarette end with nobody, then with somebody.',
  'watches the sky for rain with the face of somebody who already knows.',
];

// After dark (the drums lit), and by day.
const NIGHT = [
  '"Get by the fire. Not that close. You\'ll lose your eyebrows."',
  '"Nights are worse. Can\'t see who\'s coming."',
  '"Who\'s got wood? Who\'s got anything that burns?"',
  '"Somebody\'s screaming over by the drain again. Don\'t go look."',
  '"Keep your boots on. You might need to leave quick."',
  '"I sleep in the day. Nights you stay awake down here."',
  '"Cold enough to see your breath. Cold enough to see everyone\'s."',
  '"Lamp on the cable\'s the only light we get. Somebody\'s always stealing the bulb."',
  'holds both hands over the fire drum and turns them like toast.',
  'feeds a broken chair leg into the drum and watches it catch.',
  'pulls a hat down over both ears and curls up on the pallet.',
  'stamps their feet on the spot to keep them working.',
];
const DAY = [
  '"Get up early, you get a place in the queue. Get up late, you get rain."',
  '"Sun\'s out. Everybody\'s washing everything."',
  '"Day like this, you could almost forget. Almost."',
  '"Job board\'s been and gone. Same as yesterday."',
  '"Hot as this, the whole camp stinks by noon."',
  'spreads a damp blanket over a tent to dry in the sun.',
  'sits in the one bit of shade and guards it.',
  'washes a shirt in a bucket of grey water and wrings it out.',
];

// Their habit, said and done. Each matches the clip GLASS plays for it.
const HABIT = {
  drink: [
    '"It\'s medicinal. For the cold. And the warm. And the in between."',
    '"Still makes it out the back of Still Standing. Rough as anything. Does the job."',
    '"I\'ll stop when it stops working."',
    '"One more and I\'ll go and look for work. Promise."',
    '"Don\'t look at me like that. You\'d drink too."',
    '"First one of the day\'s the only one you remember."',
    '"I\'m not drunk. I\'m on my way."',
    '"Thomasina won\'t serve me any more. Tells me I\'ve had enough. Since when has that been a thing?"',
    'takes a long pull from a bottle with no label and wipes the neck with a sleeve.',
    'holds the bottle up to the light to see how much is left, and frowns.',
    'tucks a bottle inside the coat like something precious.',
    'sways, catches the tent pole, and acts like that was the plan.',
  ],
  opiate: [
    '"I\'m fine. I\'m just resting my eyes."',
    '"Don\'t touch me. I\'m good. I\'m really good."',
    '"Everything\'s soft round the edges. That\'s the point."',
    '"I used to be somebody who did things. Now I just do this."',
    '"If I go quiet, give me a kick. A gentle one."',
    '"Dealer by the drain cuts it with something. You can tell by the itch."',
    '"Narcan\'s behind the counter at A Stitch In Time. If you ever need to know."',
    'nods forward slowly until the chin touches the chest, then jerks back up.',
    'starts a sentence and loses it halfway, eyes half shut.',
    'scratches the nose, slow, for a long time.',
    'sits very still with a cigarette burning down to the fingers.',
    'leans against the tent pole and slides an inch at a time.',
  ],
  stim: [
    '"I\'ve got plans. Big plans. I\'ll tell you about them. Do you want to hear about them?"',
    '"Haven\'t slept since Tuesday. What\'s today?"',
    '"Somebody\'s been in my tent. Things are moved. Small things. I can tell."',
    '"I could fix that. I could fix all of that. Give me a screwdriver."',
    '"Bugs under the skin. Not real. I know they\'re not real. Still."',
    '"You\'re looking at me. Why are you looking at me?"',
    '"I\'ll pay you back Friday. Which Friday, I\'ll let you know."',
    '"Teeth are going. Don\'t care. Don\'t need them."',
    'scratches a forearm until it is red, then keeps going.',
    'takes a radio apart on a crate and can\'t remember how it goes back.',
    'looks over a shoulder, then the other one, then the first one again.',
    'grinds their jaw and taps a foot double time.',
  ],
  sick: [
    '"I need something. Anything. I\'m not fussy."',
    '"Three days clean. Feels like I\'m dying. Might be."',
    '"Everything hurts. Even my hair hurts."',
    '"You got anything? I\'ll pay you back. I always pay back. Mostly."',
    '"Bonesetter says I\'m through the worst. Bonesetter\'s a liar."',
    '"Cold, then hot, then cold. Make your mind up."',
    '"Don\'t give me credits. I know what I\'ll do with them. Give me soup."',
    '"I\'m quitting. I\'ve quit nine times. I\'m good at quitting."',
    'shakes inside a blanket in the full sun.',
    'wraps both arms round the stomach and rocks.',
    'sweats through a coat in the cold and doesn\'t take it off.',
    'retches behind a tent, then sits down where they stand.',
  ],
};

// Made-up lines: a want, what's in the way, and how they feel about it, put together as people talk. Short lists,
// a lot of combinations, and every one of them a normal thing to say.
const WANTS = ['a hot meal', 'a dry pair of socks', 'a bed with legs on it', 'one night\'s sleep', 'a shower',
  'a job, any job', 'my old flat back', 'a coat that closes', 'to see my kids', 'a door that locks', 'a tent that doesn\'t leak',
  'five minutes of quiet', 'a doctor who doesn\'t charge', 'my papers back', 'new boots'];
const BLOCKS = ['costs more than I\'ve got', 'means a queue round the block', 'needs an address', 'needs papers I lost',
  'went to whoever got there first', 'isn\'t coming this week', 'got stolen', 'is up in town where they don\'t want us',
  'needs a deposit', 'means asking my brother'];
const SHRUGS = ['So.', 'Anyway.', 'Figures.', 'Story of my life.', 'Not today, then.', 'Maybe tomorrow.', 'Whatever.', 'Same as ever.'];

function built(r) {
  const pick = (L) => L[Math.floor(r() * L.length) % L.length];
  return '"I want ' + pick(WANTS) + '. It ' + pick(BLOCKS) + '. ' + pick(SHRUGS) + '"';
}

// Is this zone the slums? A generic district, not a named place: any region can have one.
export function isSlumZone(zone) {
  const f = zone?.flags;
  return !!(f && (f.district === 'slum' || f.camp));
}

// The pool for one line, or null where the slums have nothing to say (not a slum zone).
// `night` is whether it's dark. The pool's a fresh array each call, so pickFresh's bag keys on the strings.
export function slumLines(entity, zone, night, rand = Math.random) {
  if (!isSlumZone(zone)) return null;
  const habit = slumHabit(entity);
  const pool = [...GENERAL, ...(night ? NIGHT : DAY)];
  // about one line in three from their habit, when they have one: it's what's on their mind
  if (habit) for (let i = 0; i < 3; i++) pool.push(...HABIT[habit]);
  // and a couple of made-up ones in every draw, so the bag never runs out of new things
  pool.push(built(rand), built(rand));
  return pool;
}

export const SLUM_TALK = { GENERAL, NIGHT, DAY, HABIT, WANTS, BLOCKS, SHRUGS };
