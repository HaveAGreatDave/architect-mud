// parley small talk: what somebody says to your answer after they came up to you
// (plugins/approach). No patterns: nothing typed reaches these directly. The approach
// opens with a question and marks it asked, so your next line is read against them.

export const APPROACH = {
  approach_public: {
    yes: ["Good. Good to hear.", "Glad someone is.", "Ha. Lucky you."],
    no: ["Oh no. What's happened?", "Sorry to hear that. Anything I can do?", "Yeah, it's been like that for everyone."],
    answer: {
      stranger: ["Right. Well, nice to see you.", "Huh. Okay."],
      known: ["Yeah? Not bad.", "Fair enough. Same here, really.", "Good. Keep at it."],
      familiar: ["Ha. Same old you.", "You'll have to tell me properly sometime.", "Good. I was wondering how you were getting on."],
    },
    terse: ["Right.", "Good."],
  },
  approach_home: {
    yes: { stranger: ["Is that right. Then you won't mind leaving."], familiar: ["All right. Sit down, then."] },
    no: { stranger: ["Then get out.", "Then what are you doing here?"], familiar: ["Then what's going on?"] },
    answer: {
      stranger: ["I don't care. Out. Now.", "That's not an answer. Leave before I call somebody.", "I'm not asking again. Out of my home.", "Out. I mean it."],
      known: ["Right. You could have knocked.", "Fine. Don't do it again.", "Hm. Well, you're here now."],
      familiar: ["Fair enough. You gave me a fright, that's all.", "Next time, knock. Kettle's on.", "It's fine. Come in."],
      wary: ["Get out of my home.", "I don't want you here."],
    },
    terse: ["Out.", "Leave."],
  },
};
