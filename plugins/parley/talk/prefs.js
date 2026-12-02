// parley small talk: preferences. Favourites, this-or-that, pet peeves, guilty
// pleasures. Each topic has several stances, and which one a person holds is a hash
// of their id (smalltalk.js), so everybody has their own tastes and keeps them.

export const PREFS = {
  colour: {
    match: [[/\bfav(?:ou?rite)? colou?r\b|\bwhat colou?r do you like\b|\bwhat is your colou?r\b/, 0.97]],
    stances: {
      red: ["Red. Always red.", "Red. It's the only colour that isn't grey round here."],
      blue: ["Blue. Like the sky's meant to be.", "Blue. Dark blue. Like the Basin at night, before you smell it."],
      green: ["Green. Plants green. You don't see much of it.", "Green. Don't ask why. I don't know."],
      black: ["Black. Goes with everything. Hides everything.", "Black. Doesn't show the dirt."],
      gold: ["Gold. Because I'll never have any.", "Yellow. Like a lit window when it's raining."],
      purple: ["Purple. The neon kind.", "Purple. My gran's coat was purple."],
    },
    terse: ["Grey.", "Don't have one."],
    robot: ["I see in more colours than you. I don't prefer any."],
    answer: ["Good choice.", "Huh. Suits you.", "Can't argue with that."],
  },
  number: {
    match: [[/\bfav(?:ou?rite)? number\b|\blucky number\b/, 0.97]],
    stances: { seven: ["Seven. Everyone says seven. I mean it."], three: ["Three. Good things come in threes. So do bad ones."], thirteen: ["Thirteen. Out of spite."], none: ["Numbers are for rent and bills. I don't have a favourite."] },
    terse: ["Don't have one."],
    robot: ["Zero and one. I'm sorry, that's a joke I was given."],
  },
  time_of_day: {
    match: [[/\bmorning person\b|\bnight person\b|\bnight owl\b|\bearly bird\b|\bfav(?:ou?rite)? (?:time of day|part of the day)\b|\bmornings or nights\b|\bdo you like (?:mornings|nights|the night|the dark)\b/, 0.97]],
    stances: {
      night: ["Night. The city's better with the lights on.", "Night owl. Mornings can do one.", "Late night. Everyone's honest at three in the morning."],
      morning: ["Mornings. Before anyone's awake. Best hour of the day.", "Early bird. I like getting things done before it rains."],
      dusk: ["Dusk. When the neon comes on and the sky's still a bit orange.", "Evening. Work's done and the night hasn't started."],
    },
    terse: ["Night.", "Neither."],
    robot: ["I'm the same at every hour."],
    answer: ["Fair. Each to their own.", "Ha. We'd never see each other, then."],
  },
  hot_or_cold: {
    match: [[/\bhot or cold\b|\bcold or hot\b|\bsummer or winter\b|\bwinter or summer\b|\bdo you prefer (?:the )?(?:heat|cold|warm|summer|winter)\b|\bfav(?:ou?rite)? (?:weather|season)\b/, 0.97]],
    stances: {
      hot: ["Warm. I've been cold my whole life.", "Summer. Even with the smell.", "Heat. Give me a heatwave any day."],
      cold: ["Cold. You can always put a jumper on.", "Winter. Snow makes the city quiet.", "I like it cold. Keeps people indoors."],
      rain: ["Rain, honestly. I like the sound of it.", "I'm the only person in the city who likes rain. Proud of it."],
    },
    terse: ["Cold.", "Don't care."],
    answer: ["Fair enough.", "Huh. Opposite of me."],
  },
  sweet_savoury: {
    match: [[/\bsweet or savou?ry\b|\bsavou?ry or sweet\b|\bsweet tooth\b|\bdo you like (?:sweets|chocolate|cake|spicy food|hot food)\b|\bspicy\b/, 0.92]],
    stances: {
      sweet: ["Sweet. I'd live on cake if I could.", "Sweet tooth. Terrible teeth to go with it.", "Chocolate. Real chocolate, when I can find it."],
      savoury: ["Savoury. Salt and grease.", "Give me chips over cake every time.", "Cheese. Anything with cheese."],
      spicy: ["Spicy. The hotter the better.", "If it doesn't make me cry I'm not interested.", "Hot sauce on everything. Even breakfast."],
    },
    terse: ["Salt.", "Don't care."],
    robot: ["I don't taste."],
    answer: ["Wrong, but fair.", "See, you get it."],
  },
  last_meal: {
    match: [[/\blast meal\b|\bif you could eat anything\b|\bbest (?:meal|thing) you (?:have ever|ever) (?:eaten|had)\b|\bbest food you have had\b/, 0.97]],
    stances: {
      simple: ["Egg and chips. Proper egg. Proper chips.", "My mum's stew. Can't get it anywhere else.", "Toast with real butter. Don't laugh."],
      grand: ["Steak. Real steak, from a real animal. Never had one.", "A whole roast dinner with everything. And a pudding.", "Fresh fish from somewhere clean."],
      odd: ["Noodles from the stall by the docks. At four in the morning. Best thing in the city.", "Cold pizza. I'd want to go out how I lived."],
    },
    terse: ["Anything hot.", "Don't care."],
    robot: ["I'd like to try charcoal. I'm told that's a joke."],
  },
  dream_job: {
    match: [[/\bdream job\b|\bwhat would you (?:rather|like to) do (?:instead|for a living|for work)\b|\bif you could do any job\b|\bwhat did you want to be\b|\bwhat did you want to be when you grew up\b/, 0.97]],
    stances: {
      pilot: ["Pilot. Up there, away from all this.", "I wanted to fly. Still do."],
      artist: ["Paint. Sell paintings. Starve, probably.", "Something with music. Anything with music."],
      owner: ["Own a little bar. Nothing fancy. Mine.", "My own shop. My own hours. My own rules."],
      helper: ["Nurse. Doctor, if I'd been clever.", "Teach. Little ones. Before they learn how the world works."],
      none: ["This, honestly. I'm one of the lucky ones.", "Nothing. Being rich, maybe."],
    },
    terse: ["Not this.", "Rich."],
    duty: ["This one. Most days."],
    robot: ["I was built for this one."],
    answer: ["You'd be good at that.", "Go on, then. What's stopping you?"],
  },
  worst_job: {
    match: [[/\bworst job\b|\bworst thing about your job\b|\bwhat do you hate about (?:your|the) job\b|\bworst (?:shift|day at work)\b/, 0.97]],
    lines: ["Cleaning drains for the district. Two weeks. Never again.", "The fish works. The smell never comes out.", "Night security at a vat farm. Things moved.", "Selling insurance door to door. In this city.", "The customers. Always the customers.", "Standing still for hours. My back's ruined."],
    terse: ["This one.", "All of them."],
    robot: ["I was briefly a parking meter."],
  },
  superpower: {
    match: [[/\bsuper ?power\b|\bif you could have any power\b|\bif you could fly\b|\binvisible\b|\bread minds\b|\bmagic powers?\b/, 0.95]],
    stances: {
      fly: ["Fly. Obviously. Over the Curtain and gone.", "Flying. No more walkways."],
      invisible: ["Invisible. I'd never pay for anything again.", "Invisibility. Just to get some peace."],
      time: ["Stop time. Have a nap. Start it again.", "Turn back time. Fix a few things."],
      minds: ["Read minds. Actually, no. I don't want to know.", "Know when people are lying. Save me a fortune."],
      money: ["Make money appear. Is that a power? It should be."],
    },
    terse: ["Don't care.", "Fly."],
    robot: ["I'd like to feel the rain. That isn't a superpower to you."],
    answer: ["Ha. Good one.", "That'd come in handy round here."],
  },
  island: {
    match: [[/\bdesert island\b|\bone thing you could (?:take|keep|save)\b|\bwhat would you save in a fire\b|\bif you could only keep one thing\b/, 0.97]],
    lines: ["A good knife. You can do anything with a good knife.", "My photos. Only thing I've got that I can't replace.", "A radio. I'd go mad in the quiet.", "A bottle of something strong.", "My cat. She'd hate it, but she'd come.", "A boat. That's cheating, isn't it?"],
    terse: ["Knife.", "Nothing."],
    robot: ["A charger."],
  },
  pet_peeve: {
    match: [[/\bpet peeve\b|\bwhat (?:annoys|bugs|irritates|winds you up|gets on your nerves) (?:you )?(?:the )?(?:most)?\b|\bwhat do you hate (?:most|the most)\b|\bwhat makes you angry\b|\bwhat gets on your nerves\b/, 0.97]],
    stances: {
      people: ["People who don't say thank you.", "Queue jumpers. I'd lock them up.", "People who stand still at the top of the stairs.", "Loud eaters. Can't be in a room with one."],
      city: ["Puddles you can't see till you're in them.", "The adverts that follow you down the street.", "Lifts that stop at every floor."],
      work: ["Being told to smile.", "People who click their fingers at me.", "Customers who say they know the owner."],
    },
    terse: ["You.", "People."],
    robot: ["Being kicked."],
    answer: ["Ha. Yes. That too.", "Don't get me started on that one."],
  },
  guilty_pleasure: {
    match: [[/\bguilty pleasure\b|\bsecret (?:habit|vice)\b|\bwhat is your vice\b|\bany vices\b|\bbad habits?\b/, 0.97]],
    lines: {
      stranger: ["Not telling you.", "Everyone's got one. Mine's staying mine.", "Sweets. Leave it at that."],
      familiar: ["Soap operas. All of them. I cry.", "I sing in the lift when nobody's in it.", "I buy lottery tickets. Every week. Never won.", "I talk to pigeons. They listen."],
    },
    terse: ["None.", "Drink."],
    robot: ["I watch the screen in the window opposite. Don't tell the owner."],
  },
  celebrity: {
    match: [[/\bcelebrity crush\b|\bwho do you fancy\b|\bfav(?:ou?rite)? (?:presenter|singer|actor|star|celebrity)\b|\bfamous people\b|\bwho would you like to meet\b/, 0.95]],
    lines: ["The weather girl on the late news. Don't laugh.", "Whoever reads the sport. That voice.", "I don't follow any of them. They're all bought.", "I'd like to meet Sir Charles. Shake his hand. Ask where my ticket money goes.", "Nobody famous. They're all the same up close, I bet."],
    terse: ["Nobody.", "Don't care."],
    robot: ["I'd like to meet whoever designed me. I have notes."],
  },
  ideal_date: {
    match: [[/\bideal date\b|\bperfect date\b|\bperfect (?:night|day) out\b|\bwhere would you take someone\b|\bwhat is a good date\b/, 0.97]],
    stances: {
      quiet: ["Somewhere quiet with food. That's all.", "A walk by the water at night. A cheap bottle of wine.", "Staying in. Takeaway. Something on the feeds."],
      lively: ["Dancing at the Palais. Then chips.", "A game, a bar, a late one.", "Somewhere loud where nobody can hear you being nervous."],
      fancy: ["Somewhere with tablecloths. I've never been anywhere with tablecloths.", "A rooftop. Dressed up. Lights everywhere."],
    },
    terse: ["Don't date.", "Food."],
    robot: ["I'm not able to date. I could hold the umbrella."],
    answer: ["Ha. Sounds nice.", "You've thought about that."],
  },
  favourite_place: {
    match: [[/\bfav(?:ou?rite)? (?:place|spot|bar|street|building|part of town|part of the city)\b|\bwhere do you go to (?:relax|think|get away)\b|\bwhere is your happy place\b/, 0.97]],
    stances: {
      water: ["The end of the pier. Nobody goes there.", "The waterfront at night. The lights on the Basin."],
      roof: ["My roof. Bucket of tomatoes, a chair, the whole city.", "Any roof. Up high you can't smell the street."],
      bar: ["My local. Same stool, same drink.", "The bar at the end of my street. They know me."],
      home: ["Home. Door locked. Kettle on.", "My bed. Honestly. Nowhere better."],
      park: ["The park, when it's dry. Feels like somewhere else.", "Halcyon Fields. Everything's clean there. Too clean, but clean."],
    },
    terse: ["Home.", "Not here."],
    robot: ["My charging alcove."],
    answer: ["I'll have to try it.", "Ha. I know it."],
  },
  favourite_smell: {
    match: [[/\bfav(?:ou?rite)? smell\b|\bbest smell\b|\bwhat do you like the smell of\b/, 0.97]],
    lines: ["Fresh bread. Can't remember the last time I smelled it.", "Rain on hot concrete.", "Coffee in the morning.", "Clean washing. Sounds daft.", "Petrol. Don't judge me.", "The sea, when the wind's right."],
    terse: ["Nothing round here.", "Food."],
    robot: ["I detect smells. I don't like them."],
  },
  favourite_sound: {
    match: [[/\bfav(?:ou?rite)? sound\b|\bbest sound\b|\bwhat do you like (?:the sound of|listening to)\b/, 0.97]],
    lines: ["Rain on a window when I'm inside.", "Quiet. Proper quiet. You never get it.", "A full bar laughing at the same thing.", "The trams at night. Puts me to sleep.", "A cat purring."],
    terse: ["Quiet.", "Nothing."],
    robot: ["The click when I'm plugged in."],
  },
  city_or_country: {
    match: [[/\bcity or (?:country|countryside)\b|\b(?:country|countryside) or city\b|\bwould you live in the country\b|\bdo you miss (?:nature|the country|green)\b|\bthe countryside\b/, 0.95]],
    stances: {
      city: ["City. I'd go mad in all that quiet.", "City. Out there, nobody comes when you shout."],
      country: ["Country, if there was any left. Fields. Sky.", "I'd love a field. Just one. To lie down in."],
      neither: ["Neither. Somewhere by the sea.", "Doesn't matter. Wherever's dry."],
    },
    terse: ["City.", "Neither."],
  },
  cash_or_card: {
    match: [[/\bcash or (?:card|credit|chip)\b|\bdo you (?:trust|use) (?:the )?banks?\b|\bkeep your money\b|\bunder the mattress\b/, 0.95]],
    stances: {
      cash: ["Cash. You can't hack a coin.", "Under the mattress. Banks take a fee for breathing."],
      bank: ["Bank. It's safer than my flat.", "On the chip. Everything's on the chip now."],
      worried: ["I don't trust any of it. I spend it before anyone can take it."],
    },
    terse: ["Cash.", "None of your business."],
    robot: ["I'm a terminal. I'm biased."],
  },
  tidy: {
    match: [[/\bare you (?:tidy|messy|clean|organised|organized)\b|\bneat freak\b|\bclean or messy\b|\bwhat is your place like inside\b/, 0.95]],
    stances: { tidy: ["Everything in its place. Drives people mad.", "Spotless. It's the only thing I can control."], messy: ["Messy. I know where everything is, though.", "Don't come round. Honestly."], fine: ["Clean enough. Not tidy, but clean."] },
    terse: ["Clean.", "Why?"],
  },
  punctual: {
    match: [[/\bare you (?:always )?(?:late|on time|punctual|early)\b|\bdo you run late\b/, 0.95]],
    stances: { early: ["Early. Always. I hate rushing.", "Ten minutes early, every time."], late: ["Late. Always late. I've given up apologising.", "I'm on my own time. It's slower than yours."] },
    terse: ["On time.", "Late."],
    duty: ["Never late. Not once."],
    robot: ["I'm accurate to a millisecond."],
  },
  swearing: {
    match: [[/\bdo you swear\b|\bmind your language\b|\bsorry for swearing\b|\bexcuse my language\b|\bpardon my french\b/, 0.95]],
    stances: { swears: ["Swear? Like a docker. Go ahead.", "Don't apologise. I've heard worse before breakfast."], prim: ["I don't, no. Doesn't bother me much.", "Language. I'm joking. Mostly."] },
    terse: ["Don't care.", "Whatever."],
  },
  hats_shoes: {
    match: [[/\b(?:nice|good|love your|like your) (?:shoes|boots|trainers|heels)\b|\bhow many (?:shoes|pairs)\b|\bhats\b/, 0.85]],
    lines: ["These boots? Third owner. Still waterproof.", "One pair. They do everything.", "I've got a hat for every kind of rain.", "Shoes are the only thing worth spending money on. Your feet do all the work."],
    terse: ["They're shoes.", "Thanks."],
  },
  sea_or_sky: {
    match: [[/\bthe stars\b|\bthe moon\b|\bthe sky\b|\bspace\b|\bouter space\b|\bplanets?\b|\bstargazing\b/, 0.7]],
    stances: {
      wonder: ["You can see a few stars on a clear night. I always stop and look.", "I'd go to space. In a heartbeat.", "The moon's the same moon my gran saw. I like that."],
      shrug: ["Can't see the sky for the smog.", "Space? I can't afford the tram."],
      afraid: ["Space frightens me. All that nothing.", "Don't like looking up. Too big."],
    },
    terse: ["Can't see it.", "Don't care."],
    robot: ["I'd do well in space. No rust."],
  },
  queue: {
    match: [[/\b(?:queue|queues|queueing|waiting in line|waited ages|took ages)\b/, 0.7]],
    lines: ["Everything's a queue in this city. Even dying.", "I queued an hour for a ration card once. Then they ran out.", "Bring a book. Always bring a book.", "Queue jumpers deserve whatever they get."],
    terse: ["Wait.", "Tough."],
  },
  manners: {
    match: [[/\bmanners\b|\brude people\b|\bpeople are so rude\b|\bno respect\b|\bpolite\b|\bpoliteness\b/, 0.75]],
    stances: { old: ["Manners cost nothing. Nobody's got any.", "My mum'd have clipped my ear for less."], easy: ["People are rude because they're tired. I don't take it personally.", "Manners are for people who can afford them."] },
    terse: ["Nobody has any.", "Whatever."],
  },
  art: {
    match: [[/\b(?:art|paintings?|galleries|gallery|murals?|graffiti|sculpture|artists?)\b/, 0.7], [/\bdo you like art\b|\bare you (?:artistic|creative)\b/, 0.95]],
    stances: {
      likes: ["The murals down the old streets. Best art in the city, and free.", "I like a painting. Never been to a gallery, but I like a painting.", "Graffiti's art. Don't let anyone tell you different."],
      meh: ["I don't get art. Is it meant to be a cat?", "It's all for rich people. Pictures of rich people."],
      makes: ["I draw. Mostly faces. Mostly on napkins.", "I paint, a bit. Don't ask to see."],
    },
    terse: ["Don't get it.", "Fine."],
    robot: ["I can describe a painting. I can't tell you if it's good."],
  },
  history_buff: {
    match: [[/\bdo you like history\b|\bhistory of (?:the city|this place|coldwater)\b|\bwho built (?:this|the city)\b|\bhow old is (?:this place|the city|this building)\b/, 0.95]],
    stances: { buff: ["This building's older than anyone alive. You can tell by the pipes.", "I love that stuff. Old maps, old names. The city used to be smaller."], shrug: ["History? Somebody built it, somebody'll knock it down.", "No idea. Old. Older than me."] },
    terse: ["Old.", "Don't know."],
    robot: ["My records start recently. Before that, I'd be guessing."],
  },
};
