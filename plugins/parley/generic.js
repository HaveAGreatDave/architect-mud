// parley: what anybody says when they have nothing of their own written for it.
//
// Lines by act, then by personality archetype (`flags.personality`). An NPC's own
// `flags.parley.react` always wins; these fill the gaps, so somebody with no parley
// data at all still answers a greeting, a thank-you or "what's your name?".
// {first} is the NPC's first name, {name} the player. Keep them short and plain.

const BASE = {
  greet: ['Hello.', 'Hi.', '*nods.* Alright?', 'Evening.'],
  farewell: ['See you.', 'Take care.', '*nods.* Bye.'],
  thank: ['No problem.', 'Sure.', 'Any time.'],
  praise: ['Oh. Thanks.', 'That\'s nice of you.'],
  insult: ['Charming.', 'Right. Okay.', '*stares at you.* Wow.'],
  insult_last: ['I\'m done talking to you.', '*turns away.* Leave me alone.'],
  flirt: ['*laughs, a bit awkward.* Okay.', 'Steady on.', 'You don\'t even know me.'],
  apologise: ['It\'s fine.', 'Forget it.'],
  joke: ['*snorts.* Fair.', 'Ha.'],
  complain: ['Not my problem, sorry.', 'Take it up with someone who cares.'],
  ask_feeling: ['Fine. You?', 'Getting by.', 'Could be worse.'],
  order_drink: ['I don\'t sell drinks. Try a bar.'],
  ask_name: ['{first}.', 'It\'s {first}.', '{first}. And you are?'],
  // Somebody the game calls by what they are ("a chrome attendant") has no name to give.
  ask_name_unnamed: ['No name. Just the job.', 'Nobody gave me one.', 'Does it matter?'],
  ask_job: ['This and that.', 'Bit of everything. Nothing that pays.'],
  ask_origin: ['Here, mostly.', 'Round here. Same as everyone.'],
  ask_news: ['Nothing I\'ve heard.', 'Same as always. Rent\'s up.'],
  ask_advice: ['Keep your head down.', 'Don\'t trust anyone who smiles too much.'],
  // Company (company.js): being talked about, handing off, and passing things on.
  overheard: ['*glances over.* I can hear you, you know.', '*looks up at their name.* Hm?'],
  overheard_insult: ['I heard that.', '*stares at you.* Say it to my face.'],
  overheard_praise: ['*looks pleased, pretends not to be.*'],
  defer: ['Ask {other}. That\'s theirs.', '*nods at {other}.* They\'d know.'],
  gossip_rude: ['{other} says you were rude to them.'],
  gossip_story: ['{other} says you\'re all right.'],
  continue: ['That\'s about it.', 'Nothing more to tell.', '*shrugs.* That\'s all.'],
  agree: ['Yeah.', 'Right.'],
  disagree: ['If you say so.', 'Hm. No.'],
  deflect: ['Sorry?', 'Not sure what you mean.', '*shrugs.*', 'Okay...'],
  // Names (names.js). {name} is what you said you're called, {old} what you said before.
  introduce: [
    'Nice to meet you, {name}. I\'m {first}.', '{name}. I\'ll try to remember that.', 'Hi, {name}. {first}.',
    '{name}? Good name. I\'m {first}.', '*shakes your hand.* {name}. Pleased to meet you.', 'Right, {name}. I\'m {first}, if you need anything.',
    '{name}. Got it. Welcome.', 'Hello, {name}. Don\'t think I\'ve seen you round here.', '{first}. Nice to meet you, {name}.',
  ],
  introduce_again: ['I know, {name}. You told me.', 'Yes, {name}. I haven\'t forgotten.', '*smiles.* I remember, {name}.', 'We\'ve met, {name}.'],
  introduce_other: ['{name}? You told me you were {old}.', 'Last time you said {old}. Which is it?', '*squints at you.* {name} now, is it? Fine. {name}.'],
  ask_my_name: ['{name}. Course I remember.', 'You\'re {name}.', '{name}. How could I forget?', '*laughs.* {name}. Why, have you forgotten?', '{name}, last I heard.'],
  ask_my_name_unknown: ['No idea. You never said. Who are you?', 'Should I? Remind me.', 'Sorry. I don\'t think you told me. What is it?', 'You\'ve got one of those faces. Name?'],
  ask_your_name: ['And you are?', 'Don\'t think we\'ve met. What\'s your name?', 'I\'m {first}, by the way. You?', 'Haven\'t seen you before. Got a name?', 'What do I call you?'],
};

// Only what's different about each kind of person.
const BY_PERSONALITY = {
  bartender: {
    introduce: ["{name}. What are you drinking, {name}?", "Good to meet you, {name}. I'm {first}. First one's not free.", "{name}. I'll remember. Bartenders always do."],
    ask_your_name: ["What do I call you, then?", "Name? I like to know who's running a tab."],
    greet: ['What can I get you?', 'Evening. Drink?'],
    order_drink: ['Sure. Have a look at the menu.', 'Coming up. What\'ll it be?'],
    ask_job: ['I pour drinks. You\'re looking at it.'],
    ask_news: ['People tell bartenders everything. I don\'t tell anyone anything.'],
    complain: ['Drink\'s a drink. It\'s not the Ritz.'],
  },
  vendor: {
    introduce: ["{name}. Nice to meet you. Need anything?", "Hello, {name}. I'm {first}. Shout if you want help."],
    greet: ['Hi. Looking for anything?', 'Hello. Have a look around.'],
    ask_job: ['I sell things. You buy them. Easy.'],
    order_drink: ['Not that sort of shop.'],
    complain: ['Prices are the prices.'],
  },
  chatty: {
    introduce: ["{name}! Oh, I love that. I'm {first}. Where are you from, {name}?", "{name}! Lovely to meet you. I'll never forget it now."],
    ask_your_name: ["Ooh, and who are you?", "I don't know you! What's your name?"],
    greet: ['Oh, hello! How are you?', 'Hiya! Don\'t think I know you.'],
    ask_feeling: ['Oh, you know. Busy, busy. You?'],
    ask_news: ['Oh, where do I start? Actually, I\'d better not.'],
    deflect: ['Ha! Sorry, lost me there.', 'Oh, you\'re funny. I think.'],
  },
  gruff: {
    introduce: ["*grunts.* {name}.", "{name}. Right.", "Didn't ask. {name}, then."],
    introduce_again: ["I know.", "You said."],
    ask_your_name: ["Who are you?", "And you are?"],
    greet: ['*grunts.*', 'What.'],
    thank: ['*grunts.*'],
    ask_feeling: ['Fine.'],
    ask_name: ['Why?'],
    deflect: ['*grunts.*', 'What?'],
  },
  quiet: {
    introduce: ["*nods.* {name}.", "...{first}. Hi, {name}."],
    ask_your_name: ["...And you?"],
    greet: ['*nods.*', '...Hi.'],
    ask_feeling: ['*shrugs.* Okay.'],
    deflect: ['*says nothing.*', '...'],
  },
  guard: {
    introduce: ["Noted, {name}.", "{name}. I'll remember that face.", "{name}. Keep out of trouble, {name}."],
    introduce_other: ["{name}? Your last name was {old}. Want to try again?"],
    ask_your_name: ["Name?", "Who are you, then?"],
    greet: ['Move along.', 'Keep it moving.'],
    ask_job: ['Keeping the peace. Mostly from people like you.'],
    flirt: ['On duty.'],
    insult: ['Want to try that again? Slower?'],
    deflect: ['Move along.'],
  },
  dealer: {
    introduce: ["{name}. Sure. If that's what you want me to call you.", "Names don't matter here, {name}. But fine."],
    ask_your_name: ["What do I call you? Not your real one."],
    greet: ['*glances over.* Yeah?'],
    ask_name: ['Names cost extra.'],
    ask_job: ['I don\'t have a job. I have friends.'],
    ask_news: ['Not to you.'],
  },
};
BY_PERSONALITY.stripper = {
  introduce: ["{name}. Cute. I'm {first}. Well, in here I am.", "Hi, {name}. I'll remember you if you tip."],
  ask_your_name: ["What's your name, sweetheart?", "And who are you, babe?"],
  greet: ["Hey, sweetheart. First time in?", "Hi, babe. Looking for a dance?", "*smiles.* Hey you."],
  ask_name: ["Call me {first}. Everyone does.", "{first}. Stage name, before you ask."],
  ask_job: ["I dance. You're watching me do it.", "I'm a dancer, babe. Tips on the stage."],
  ask_feeling: ["Better if you tip.", "Feet hurt. Otherwise great.", "Living the dream, sweetheart."],
  flirt: ["That's sweet. Still costs the same.", "*laughs.* They all say that.", "Careful. I charge by the song."],
  praise: ["Thanks, babe. Tip jar's right there.", "Aw. Say it with money."],
  insult: ["Bouncer.", "Nice. Enjoy the pavement.", "*waves at the door staff.*"],
  insult_last: ["Right. Out. Bouncer!"],
  thank: ["Any time, sweetheart."],
  farewell: ["Come back soon, babe.", "Bye, sweetheart. Tell your friends."],
  complain: ["Take it up with the bar. I just dance."],
  order_drink: ["Bar's over there. Get me one while you're at it."],
  deflect: ["Mm-hm. Sure, babe.", "*smiles and doesn't answer.*", "You're cute when you're confused."],
};
BY_PERSONALITY.consort = {
  introduce: ["Hello, {name}.", "{name}. I'll remember."],
  ask_your_name: ["Who are you?"],
  greet: ["Hello.", "*looks up.* Oh. Hello."],
  ask_job: ["I'm on an arrangement. It's private."],
  flirt: ["I'm spoken for.", "That's kind. I'm taken."],
  praise: ["Thank you."],
  insult: ["I'll tell my keeper you said that.", "Please leave."],
  deflect: ["I'd rather not say.", "*smiles politely.*"],
};
BY_PERSONALITY.travelling_vendor = BY_PERSONALITY.vendor;
BY_PERSONALITY.police = BY_PERSONALITY.guard;
BY_PERSONALITY.stoic = BY_PERSONALITY.quiet;
BY_PERSONALITY.thug = BY_PERSONALITY.gruff;
BY_PERSONALITY.lowlife = BY_PERSONALITY.dealer;

// → a list of lines for this act, or null.
export function genericLines(npc, key) {
  const own = BY_PERSONALITY[npc?.flags?.personality]?.[key];
  return own || BASE[key] || null;
}
