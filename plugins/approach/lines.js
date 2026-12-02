// approach: what people say when they come up to you, and the answers you can click.
// Openers are by relation tier, falling toward stranger; `<tier>_terse` is for the
// gruff, quiet and stoic. {name} is you, {first} their first name. Short and plain.

export const OPEN_PUBLIC = {
  stranger: ["Hey. Don't I know you from somewhere?"],
  known: [
    "Oh, hey. {name}, isn't it?", "Hey, it's you. How's it going?", "*waves.* Hiya. Fancy seeing you.",
    "Hey. Thought that was you.", "Oh, hello again. You all right?", "Hey! What are you doing round here?",
  ],
  known_terse: ["*nods at you.* {name}.", "Oh. You.", "*lifts a hand.* All right."],
  familiar: [
    "{name}! Fancy seeing you here. How've you been?", "Hey, {name}. I was just thinking about you. How are you?",
    "*waves you over.* {name}! Come here. What's new?", "There you are. Where have you been hiding?",
    "Oi, {name}! You look well. Do you?", "Hey you. Out and about, then?", "{name}! Thank god, a friendly face.",
  ],
  familiar_terse: ["*comes over.* {name}. Keeping out of trouble?", "Hey. You all right?"],
  close: [
    "{name}! *grins.* Get over here. How are you doing?", "There's my favourite person. How've you been?",
    "*hugs you.* I haven't seen you in ages. Everything all right?", "{name}! I was hoping I'd run into you.",
    "You! Come on, tell me everything. How are you?",
  ],
  close_terse: ["*claps you on the shoulder.* {name}. Good to see you.", "*actually smiles.* There you are."],
  wary: ["*sees you and looks away.*"],
};

export const OPEN_HOME = {
  stranger: [
    "Who the hell are you? What are you doing in my home?", "*jumps.* Excuse me? This is my flat.",
    "How did you get in here? What do you want?", "Hey! You can't just walk in here. Who are you?",
    "*backs away.* I don't know you. What are you doing in my home?",
  ],
  stranger_terse: ["*stares at you.* Out.", "Wrong door. Leave.", "Who are you? Get out."],
  known: [
    "{name}? What are you doing in here?", "*startled.* Oh. It's you. Did I leave the door open?",
    "{name}. This is my home, you know. What do you want?", "Hello? You could have knocked.",
  ],
  known_terse: ["You. Why are you in my home?", "*frowns.* Knock next time. What?"],
  familiar: [
    "Oh! {name}. You gave me a fright. Everything all right?", "{name}? Come in, I suppose. What's up?",
    "*laughs.* You could have knocked. What brings you round?", "Oh, it's you. Thought I was being robbed. What's going on?",
  ],
  familiar_terse: ["*relaxes.* Oh. It's you. What's up?"],
  close: [
    "{name}! Come in, come in. You scared me. What's wrong?", "*hugs you.* What a surprise. Everything okay?",
    "Oh, it's you. Sit down. Kettle's on. What's happened?",
  ],
  close_terse: ["*lets out a breath.* Only you. Sit down. What's up?"],
  wary: ["You. Get out of my home.", "*grabs the nearest heavy thing.* Out. Now."],
  hostile: ["Get out of my home before I call the cops.", "You've got some nerve. Out!"],
};

// Clicked answers in their home. `react(friend)` → { lines, warmth, mood, end }.
export const HOME_REPLIES = [
  { id: 'sorry', label: "Sorry, wrong door.", react: (friend) => friend
    ? { lines: ["Ha. Wrong door, my foot. Come in, then."], warmth: 1 }
    : { lines: ["Wrong door? Then get out of it.", "Right. Well, out you go.", "Next time, check. Go on."], mood: 'annoyed', end: true } },
  { id: 'friend', label: "It's me. I came to see you.", react: (friend) => friend
    ? { lines: ["Well, that's nice. Sit down.", "Aw. Go on, then. Come in properly.", "You could've called. But it's good to see you."], warmth: 2, mood: 'happy' }
    : { lines: ["See me? I don't even know you. Out.", "I've never seen you before in my life. Leave.", "That's not funny. Get out."], warmth: -3, mood: 'afraid', end: true } },
  { id: 'looking', label: "Just looking around.", react: (friend) => friend
    ? { lines: ["Looking around? In my flat? You're weird. Sit down."], warmth: -1 }
    : { lines: ["Looking around? It's my HOME. Get out before I call someone.", "Get out. Now. I'm calling the cops."], warmth: -5, mood: 'angry', end: true } },
  { id: 'rude', label: "None of your business.", react: (friend) => friend
    ? { lines: ["It's my flat! It is my business. What's got into you?"], warmth: -4, mood: 'annoyed' }
    : { lines: ["None of my business? This is my home! Get out!", "Right. I'm calling someone."], warmth: -8, mood: 'angry', end: true } },
];

// Clicked answers out in public. Each is said as words and parley answers it.
export const PUBLIC_REPLIES = [
  { id: 'hi', label: "Good to see you too.", say: "good to see you" },
  { id: 'how', label: "Not bad. How are you?", say: "how are you" },
  { id: 'up', label: "What are you up to?", say: "what are you up to" },
  { id: 'news', label: "Heard anything new?", say: "heard anything new" },
];
