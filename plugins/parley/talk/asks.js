// parley small talk: the shapes of a question, whatever it's about. "Do you like X",
// "what do you think of X", "have you ever", "what's your favourite". These weigh
// less than any topic of their own, so "do you like music" is music; they catch the
// rest. {thing} is what you asked about, with "my" and "your" swapped round.

export const ASKS = {
  do_you_like: {
    match: [
      [/\bdo you (?:like|enjoy|love|dig) (?<thing>.+)/, 0.6],
      [/\bare you (?:into|a fan of|keen on) (?<thing>.+)/, 0.6],
      [/\bhow do you feel about (?<thing>.+)/, 0.6],
    ],
    stances: {
      likes: ["{thing}? Yeah, I do.", "I like {thing}, yeah. Why?", "Can't get enough of {thing}, honestly.", "Yeah. {thing} is all right.", "Love it. Don't tell anyone.", "I do, actually. Do you?"],
      hates: ["{thing}? Not really.", "Can't stand {thing}.", "No. Not my thing at all.", "Not much, no. You?", "Hate it. Next question."],
      meh: ["{thing}? It's fine, I suppose.", "Never really thought about it.", "Don't mind it either way.", "Sometimes. Depends on the day.", "Eh. It's all right."],
    },
    weights: { likes: 2, hates: 1, meh: 2 },
    terse: ["No.", "Sometimes.", "It's fine.", "Why?"],
    duty: ["Not while I'm on shift, I don't.", "I don't have opinions on duty.", "Ask me when I'm off."],
    robot: ["I don't have preferences. I can pretend to, if it helps.", "Liking things isn't part of the job."],
    warm: ["Oh, {thing}! Yes. Don't get me started.", "Ooh, I do. Do you?"],
    yes: ["Good taste.", "See, we'd get on.", "Knew you would."],
    no: ["Fair enough. Each to their own.", "Your loss.", "Well, more for me."],
  },
  opinion: {
    match: [
      [/\bwhat do you (?:think|reckon|make) (?:of|about) (?<thing>.+)/, 0.6],
      [/\bwhat is your (?:opinion|take|view|feeling) (?:on|of|about) (?<thing>.+)/, 0.6],
      [/\bany (?:thoughts|opinion) on (?<thing>.+)/, 0.6],
    ],
    stances: {
      likes: ["{thing}? I think it's fine. Better than most things.", "Honestly? I quite like {thing}.", "Good, I reckon. Not everyone agrees.", "I'm all for it."],
      hates: ["{thing}? Don't get me started.", "Not a fan.", "I think it's a waste of everyone's time.", "Overrated. There, I said it."],
      meh: ["Haven't really thought about it.", "{thing}? No strong feelings.", "Could take it or leave it.", "Depends who's asking.", "I try not to have opinions. They cost money round here."],
    },
    weights: { likes: 1, hates: 1, meh: 2 },
    terse: ["Don't care.", "No opinion.", "It's fine."],
    duty: ["No comment.", "Not my place to say."],
    robot: ["I have no opinion of {thing}. I could fetch one."],
    answer: ["Fair enough.", "Huh. Maybe you're right.", "Hadn't thought of it like that."],
  },
  have_you_ever: {
    match: [
      [/\bhave you ever (?<thing>.+)/, 0.6],
      [/\bdid you ever (?<thing>.+)/, 0.6],
      [/\bhave you been (?<thing>to .+)/, 0.6],
    ],
    stances: {
      yes: ["Once. Didn't do it again.", "Yeah, a few times. Why?", "Course I have. Who hasn't?", "Once, years back. Long story.", "Yeah. Wouldn't recommend it.", "I have, actually. You?"],
      no: ["No. Never.", "Can't say I have.", "No, and I'm not about to start.", "Never had the chance. Or the money.", "Not yet. Ask me again next year."],
    },
    terse: ["No.", "Once.", "Why?"],
    duty: ["I couldn't possibly say.", "Not on duty."],
    robot: ["Not that I have a record of."],
    yes: ["Yeah? How was it?", "Ha. Rather you than me.", "And you lived."],
    no: ["Probably for the best.", "Me neither, really."],
  },
  do_you_ever: {
    match: [[/\bdo you ever (?<thing>.+)/, 0.6], [/\bdo you (?:often|sometimes|usually) (?<thing>.+)/, 0.55]],
    stances: {
      yes: ["Sometimes. Doesn't everyone?", "All the time. Too much, probably.", "Now and then.", "More than I'd like to admit."],
      no: ["Not really.", "No. Never saw the point.", "Hardly ever.", "No. Do you?"],
    },
    terse: ["Sometimes.", "No."],
    robot: ["Not in the way you mean."],
    answer: ["Huh. Takes all sorts.", "Each to their own.", "Fair."],
  },
  favourite: {
    match: [
      [/\bwhat is your fav(?:ou?rite)? (?<thing>.+)/, 0.55],
      [/\bdo you have a fav(?:ou?rite)? (?<thing>.+)/, 0.55],
      [/\bwhat (?<thing>[a-z]+) do you like (?:best|most)\b/, 0.55],
    ],
    lines: ["Favourite {thing}? Don't really have one.", "Oh, I don't know. Ask me later.", "Couldn't pick one. What's yours?", "I used to have one. Can't remember now.", "Hard to say. Depends on the day.", "Whatever's cheapest, usually."],
    terse: ["Don't have one.", "No idea."],
    robot: ["I don't rank things."],
    answer: ["Good choice.", "Huh. Wouldn't have guessed.", "Yeah, that's a good one."],
  },
  would_you_rather: {
    match: [[/\bwould you rather\b/, 0.75], [/\bwhich would you (?:pick|choose)\b/, 0.7], [/\bif you had to choose\b/, 0.7]],
    lines: ["Neither, if I'm honest.", "The first one. No, the second. No. Neither.", "That's a horrible question.", "The second one. Easy.", "Whichever one pays.", "Can I say neither?", "Oh, the first. Obviously."],
    terse: ["Neither.", "The first one."],
    robot: ["I'd pick whichever one I was told to."],
    answer: ["Really? Weird choice.", "Yeah, fair.", "Bold."],
  },
  what_if: {
    match: [[/^what if\b/, 0.6], [/\bimagine if\b/, 0.6], [/\bwhat would you do if\b/, 0.7], [/\bif you (?:could|won|had)\b/, 0.6]],
    lines: ["I'd probably panic, honestly.", "Then we'd all be in trouble.", "Don't know. Never happens, does it?", "I'd leave. Quick as I could.", "I'd sit down and have a drink. Then I'd think about it.", "That's a big if.", "I'd tell nobody, that's what I'd do.", "Pay off what I owe. Then sleep for a week."],
    terse: ["Wouldn't happen.", "Don't know."],
    robot: ["I'd carry on, I imagine."],
    answer: ["Ha. You've thought about this.", "Yeah, I'd probably do that too."],
  },
  is_it_true: {
    match: [[/\bis it true\b/, 0.7], [/\bi heard (?:that|you)\b/, 0.6], [/\bsomeone (?:said|told me)\b/, 0.6], [/\bpeople say\b/, 0.55], [/\bis there a rumou?r\b/, 0.6]],
    lines: ["Never heard that.", "First I've heard of it.", "Probably not. People say all sorts.", "Who told you that?", "Could be. Wouldn't surprise me.", "If it is, nobody told me.", "Half of what you hear round here is rubbish. The other half's worse.", "Don't believe everything you hear."],
    terse: ["No.", "Who said that?", "Don't know."],
    duty: ["I can't comment on that.", "Where'd you hear that?"],
    answer: ["Huh. Well, don't spread it about.", "I'd keep that to myself, if I were you."],
  },
  heard_of: {
    match: [[/\b(?:have you|you ever) heard (?:of|about) (?<thing>.+)/, 0.6], [/\bdo you know (?:anything )?about (?<thing>.+)/, 0.55]],
    stances: {
      yes: ["{thing}? Yeah, I've heard of it.", "Heard the name. Don't know much more.", "Yeah, a bit. Why?", "Course. Who hasn't?"],
      no: ["{thing}? No, never.", "Doesn't ring a bell.", "Can't say I have. What is it?", "No. Should I have?"],
    },
    terse: ["No.", "Heard of it."],
    robot: ["Nothing comes up."],
    answer: ["Huh. Learn something new.", "Sounds like a lot of bother.", "Right. I'll take your word for it."],
  },
  can_you: {
    match: [[/^(?:can|could) you (?<thing>.+)/, 0.5], [/^are you able to (?<thing>.+)/, 0.5]],
    lines: ["Depends what it is.", "Probably not, sorry.", "Not right now.", "I could. Doesn't mean I will.", "Maybe. What's in it for me?", "Not without getting in trouble."],
    terse: ["No.", "Maybe.", "Depends."],
    duty: ["Not on duty.", "Not my job."],
    robot: ["Not within my instructions."],
  },
  would_you: {
    match: [[/^would you (?<thing>.+)/, 0.5], [/^will you (?<thing>.+)/, 0.45]],
    lines: ["Depends.", "Probably not.", "Maybe. Ask me again later.", "For the right money, sure.", "I'd have to think about it.", "Not in a million years."],
    terse: ["No.", "Depends."],
    robot: ["If I was told to."],
  },
  why_you: {
    match: [[/^why (?:do|are|did|would|is|were) you\b/, 0.5], [/^how come you\b/, 0.5]],
    lines: ["Habit, mostly.", "Why not?", "Somebody has to.", "Honestly? No idea.", "It made sense at the time.", "Long story. Short version, money.", "Same reason as everyone else."],
    terse: ["Because.", "Why not?"],
    duty: ["Orders."],
    robot: ["I was made to."],
  },
  what_is: {
    match: [[/^what is (?:a |an |the )?(?<thing>[a-z ]{3,30})\??$/, 0.4], [/^what are (?<thing>[a-z ]{3,30})\??$/, 0.4]],
    lines: ["{thing}? No idea, sorry.", "Couldn't tell you.", "Ask someone cleverer than me.", "I know what I don't know, and that's one.", "Something expensive, probably."],
    terse: ["Don't know.", "No idea."],
    robot: ["I don't have that information."],
  },
  about_you: {
    match: [
      [/\btell me (?:a bit |a little |something )?about (?:yourself|you)\b/, 0.85],
      [/\bwhat (?:are|is) you like\b/, 0.7],
      [/\bwhat is your story\b/, 0.85],
      [/\bwhat is your deal\b/, 0.85],
      [/\bwho are you really\b/, 0.85],
      [/\bget to know you\b/, 0.8],
    ],
    lines: {
      stranger: ["Not much to tell. I work, I sleep, I pay rent.", "Me? Nothing interesting. Honest.", "We've only just met. Slow down.", "I'm just somebody trying to get through the week.", "I keep my head down. That's about it."],
      familiar: ["You know most of it. Work, home, worry.", "I'm more interesting than I look. Not much more.", "I like quiet, cheap food and people who pay me back."],
    },
    terse: ["Nothing to tell.", "No."],
    duty: ["I'm the one asking the questions."],
    robot: ["I'm a unit. I do my job. That's all of it."],
    warm: ["Oh, where to start! Well, I'm a people person, as you can probably tell.", "Me? I'm an open book. What do you want to know?"],
  },
  your_name_meaning: {
    match: [[/\b(?:nice|lovely|good|cool|funny|weird|unusual) name\b/, 0.8], [/\bwhere is your name from\b/, 0.85], [/\bwho named you\b/, 0.85]],
    lines: ["Thanks. My mum picked it.", "It was my gran's.", "Not my choice, believe me.", "I've had worse ones. Nicknames, mostly.", "People get it wrong all the time."],
    terse: ["It's a name.", "Thanks."],
    robot: ["It's a serial, mostly."],
  },
};
