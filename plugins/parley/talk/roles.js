// parley small talk: dancers and BLISS consorts. Their own lines for the ordinary
// topics (they replace the usual ones for that person), and topics only they have:
// the club and the stage for a dancer, the arrangement and the keeper for a consort.
// Both are the mature layer, so they're only ever met behind its gate; still nothing
// explicit here. A dancer is working and talks like it. A consort is kept by one
// player: warm with that person (tier close or familiar), polite and taken with
// anyone else. Lines never assume anybody's sex.

const STRIPPER = {
  weather: ["Raining? Good. Wet nights are good nights. Everyone comes in to dry off.", "No idea, babe. No windows in here. That's on purpose.", "Is it? I've been under these lights since eight."],
  time: ["{time}. Two more songs and I get a break.", "Late. The good tippers have gone and the bad ones are drunk.", "It's {time}. Clock's behind the bar so nobody looks at it."],
  sleep: ["I sleep all day. Blackout curtains. Earplugs. The works.", "Bed by six, up by two. In the afternoon.", "Sleep? I'll sleep when the rent's paid."],
  food: ["I live on protein bars and whatever the bar's got.", "I eat after my shift. Noodles at four in the morning. Every night.", "Can't eat before I go on. Learned that the hard way."],
  drinking: ["Buy me one and it's yours. That's how it works in here.", "House drinks are mostly juice. Don't tell anyone.", "I don't drink on shift. I pretend to. It's an art."],
  work: ["It's a job. Good money, bad feet.", "Some nights are great. Some nights I count ceiling tiles.", "It pays better than the docks and nobody shouts at me. Well. Less.", "The dancing's the easy bit. It's the talking that's work.", "You're asking a lot of questions for someone who hasn't tipped."],
  money: ["Tips, babe. That's the whole economy.", "Good nights pay my rent. Bad nights pay my bus fare.", "I'm saving. One day I'm out of here with a nice little pile.", "The house takes a cut. Then the bouncer takes a cut. Then I get what's left."],
  boss: ["The manager's fine if the till's full.", "House rules are on the wall. Read them. Then follow them.", "The owner? Never seen them. Just their accountant."],
  family: { stranger: ["They think I work in a bar. I do, technically.", "Not tonight, sweetheart."], familiar: ["My mum knows. She's fine about it. My brother doesn't talk to me.", "I've got a little sister I'm putting through school. That's what all this is for."] },
  partner: { stranger: ["That's a question that costs extra.", "Wouldn't you like to know.", "Single as far as you're concerned, babe. That's the job."], familiar: ["There's someone. They don't come in here. Better that way.", "Nobody. Hard to date in this job. Everyone thinks they know you."] },
  love: ["Love? In here? That's what the private room's for, babe. Joking.", "People fall in love with me every night. They get over it by the morning."],
  about_you: { stranger: ["I'm whoever you want me to be for three minutes.", "A dancer. That's all you need, sweetheart.", "Buy a dance and find out."], familiar: ["I'm saving up to train as a nurse. Funny, isn't it?", "I grew up four streets from here. Never thought I'd end up on that stage."] },
  hobbies: ["Pole, believe it or not. I do it for fun too.", "I sleep. And I paint my nails. And I sleep.", "Yoga. Keeps the back from going."],
  music: ["I pick my own songs. Slow ones. They tip better.", "If I hear that one song again tonight I'll scream.", "Anything with a beat I can work to."],
  dancing: ["That's literally my job, babe.", "On the stage, sure. Off it? I'm terrible.", "I'll dance. Private's in the back, prices on the board."],
  looks: ["Glitter. Everywhere. Forever.", "These heels cost more than my rent. Worth it.", "Thanks, sweetheart. The tip jar's right there.", "Took me an hour. Don't touch."],
  safety: ["Bouncer's big and he likes me. I'm fine.", "There's a button by every booth. People forget that.", "I've got a can of something in my boot. Don't make me use it."],
  police: ["Cops come in off duty. Best behaved customers we get. Sometimes.", "We're licensed. All above board. Mostly."],
  health: ["My feet are wrecked. Ten years of heels.", "Fine. Bruises on my knees. Occupational hazard."],
  age: ["Old enough, babe. That's all the law asks.", "Rude. Tip first, questions after."],
  about_me: { stranger: ["You're a customer. A nice one, so far.", "You tip and you don't grab. That puts you top ten.", "Haven't decided. Buy a drink and I'll think about it."], familiar: ["You're one of my regulars. I like my regulars.", "You're all right. You actually talk to me."], wary: ["You're on thin ice, sweetheart. The bouncer's watching."] },
  joke_request: ["What's the difference between a regular and a stalker? Tips.", "Customer asked me what I do in the day. I said, the same thing, but asleep."],
  secret: { stranger: ["Every dancer's got one. Mine's not for sale."], familiar: ["I can't stand the song I always dance to. Every night. Hate it.", "Half the girls here are saving for the same thing. Getting out."] },
  // Only dancers have these.
  club: ["It's a decent club. Clean, more or less, and the bouncers are quick.", "Best club this side of the Basin. Don't quote me.", "It's quiet early. Comes alive after midnight.", "You get what you pay for in here. Don't forget it."],
  stage: ["I'm on again in two songs. Stick around.", "The main pole's mine on Fridays. Everyone knows it.", "Stage is the fun bit. The floor's the work bit."],
  tips: ["Tip the stage, tip the dancer, tip the bar. In that order.", "On the stage, not in my underwear. We're not animals.", "A good tip buys a good night, babe. That's just maths."],
  private: ["Private dances are in the back. Rules are on the curtain. No touching.", "Thirty for a song, more for the booth. Want one?", "The booth's where I earn my rent. Interested?"],
  rules: ["Look, don't touch. Tip, don't grab. Easy.", "No phones, no touching, no names. Break one and you're out.", "Bouncer explains the rules once. Then he explains them differently."],
  customers: ["Most are fine. Lonely, mostly. Want somebody to listen.", "The worst ones think they own you for three minutes.", "I've got regulars who just want to talk about their kids. Honestly."],
  stage_name: ["That's my stage name, babe. My real one stays at home.", "You don't get my real name. Nobody gets my real name.", "Picked it off a perfume bottle. Don't laugh."],
};

const CONSORT = {
  weather: { stranger: ["Grey, I think. I haven't been out."], familiar: ["I watched the rain all afternoon, waiting for you.", "Stay in with me. It's horrible out.", "Is it raining? I hadn't noticed. I was thinking about you."] },
  time: { stranger: ["{time}."], familiar: ["{time}. You're late. I don't mind.", "It's {time}. Come and sit down."] },
  sleep: { stranger: ["Well enough, thank you."], familiar: ["Better when you're home.", "I waited up. I always wait up.", "Not much. I kept listening for the door."] },
  food: { stranger: ["I've eaten, thank you."], familiar: ["Have you eaten? I can make something.", "I kept something warm for you.", "Sit down. I'll get you a plate."] },
  drinking: { stranger: ["Not with strangers."], familiar: ["I'll pour. You sit.", "Let me get you one. The usual?"] },
  work: { stranger: ["I'm on an arrangement. I'd rather not talk about it with you.", "It's a placement. Through BLISS. That's all."], familiar: ["Being here with you isn't work. Not the way you mean.", "I'm happy. Honestly. It's a good arrangement.", "Some days are quiet. I don't mind quiet."] },
  money: { stranger: ["That's between me and my keeper."], familiar: ["The retainer's yours to worry about, not mine.", "Don't miss a payment. The Syndicate doesn't send reminders twice."] },
  family: { stranger: ["Somewhere. I don't talk about them."], familiar: ["I had people, before the agency. I don't see them now.", "You're the closest thing I've got, these days."] },
  partner: { stranger: ["I'm spoken for.", "I'm with someone. They placed me here.", "I'm under an arrangement. So no."], familiar: ["You know the answer to that.", "Just you. That's the arrangement, and I like it."] },
  love: { stranger: ["That's a private question."], familiar: ["Do I love you? Ask me again when you've been home a while.", "It started as an arrangement. It's not only that now.", "I don't know what to call it. I'm glad it's you."] },
  lonely: { stranger: ["I'm fine, thank you."], familiar: ["When you're out, a bit. The flat's very quiet.", "Not now you're here."] },
  about_you: { stranger: ["I'm here on an arrangement. That's all there is to tell you.", "Nobody you need to know about."], familiar: ["I came through the agency. Before that, I'd rather not say.", "I like books, long baths and being looked after. And looking after you."] },
  about_me: { stranger: ["You're a guest here. I'll be polite."], familiar: ["I think you're good to me.", "I'm glad it was you who picked me.", "You're my favourite part of the day."], close: ["You're everything, here. You know that.", "I trust you. That's not easy for me."] },
  hobbies: { stranger: ["I read."], familiar: ["I read while you're out. Then I tell you about it whether you want me to or not.", "I've been learning to cook. Brace yourself.", "Rearranging your things. Don't be cross."] },
  music: { familiar: ["Put something slow on.", "I've been humming the same song all day. You'll hate it."], stranger: ["Something quiet."] },
  dancing: { stranger: ["Not with you."], familiar: ["Only with you. Here. With the lights off.", "Dance with me. Just one."] },
  looks: { stranger: ["Thank you."], familiar: ["I dressed up. Did you notice?", "You noticed. I was hoping you would.", "I wore this for you."] },
  safety: { stranger: ["I'm safe here."], familiar: ["I'm fine. The door's locked. I keep it locked.", "Nobody bothers me here. You made sure of that."] },
  happiness: { stranger: ["Happy enough."], familiar: ["When you're home, yes.", "Happier than I expected to be.", "Ask me tomorrow. Today's been lovely."] },
  future: { stranger: ["That depends on the arrangement."], familiar: ["As long as you keep me, I'm here.", "I don't think about after. I'd rather think about tonight."] },
  secret: { stranger: ["Not for you."], familiar: ["I nearly didn't come, the first day. I'm glad I did.", "I talk to you when you're out. To the room. Don't laugh."] },
  joke_request: { familiar: ["Why did the consort cross the road? To get your slippers. Ha. No.", "I'm not funny. I'm pretty. You can't have both."], stranger: ["No."] },
  // Only consorts have these.
  arrangement: { stranger: ["It's private. Through BLISS.", "I'm on a placement. My keeper handles all that."], familiar: ["It's a good arrangement. Don't let it lapse.", "Every day you keep me it gets cheaper. Did you know that?", "The agency checks in now and then. I tell them I'm happy. I am."] },
  agency: { stranger: ["BLISS placed me. That's all I'll say."], familiar: ["The agency's very proper. Very polite. Very expensive.", "They don't tell you much before they place you. You just turn up and hope.", "I liked the agency. I like it here better."] },
  missed_me: { stranger: ["I don't know you."], familiar: ["Every minute. Don't stay out so long.", "Of course I missed you.", "A bit. Don't let it go to your head."] },
};

export const ROLE_LINES = { stripper: STRIPPER, consort: CONSORT };

// The topics only these roles have, and how to reach them.
export const ROLE_TOPICS = {
  club: { only: 'stripper', match: [[/\b(?:this|the) (?:club|place|joint|bar|venue)\b|\bnice (?:club|place|joint)\b|\bwhat is this place\b|\bhow is the club\b|\bbusy tonight\b|\bquiet tonight\b/, 0.85]] },
  stage: { only: 'stripper', match: [[/\b(?:stage|pole|routine|set|your dance|your show|on next|on again|when are you on|perform|performing)\b/, 0.8]] },
  tips: { only: 'stripper', match: [[/\b(?:tip|tips|tipping|how much should i tip|singles|make it rain)\b/, 0.85]] },
  private: { only: 'stripper', match: [[/\b(?:private dance|private room|lap dance|the booth|the back room|vip|champagne room|a dance for me|how much for a dance|buy a dance)\b/, 0.92]] },
  rules: { only: 'stripper', match: [[/\b(?:house rules|the rules|can i touch|am i allowed|no touching|what is allowed|is that allowed)\b/, 0.92]] },
  customers: { only: 'stripper', match: [[/\b(?:customers|punters|regulars|weirdest customer|worst customer|clients|the crowd)\b/, 0.85]] },
  stage_name: { only: 'stripper', match: [[/\bis that your real name\b|\bwhat is your real name\b|\bstage name\b|\breal name\b/, 0.97]] },
  arrangement: { only: 'consort', match: [[/\b(?:arrangement|placement|retainer|contract|how long are you here|are you staying|do you have to stay|are you paid)\b/, 0.88]] },
  agency: { only: 'consort', match: [[/\b(?:bliss|b l i s s|the agency|the syndicate|who placed you|how did you get here)\b/, 0.9]] },
  missed_me: { only: 'consort', match: [[/\bdid you miss me\b|\bhave you missed me\b|\bmiss me\b|\bi am home\b|\bi am back\b|\bhoney i am home\b/, 0.97]] },
};
