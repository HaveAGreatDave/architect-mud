// Chip Vega and Dusty Merriman on camera in the Coliseum's press box (build-booth-shows.mjs builds the rows).
//
// Conversations in the format of client/shared/sequence.js talkFromText: a blank line starts another one, an
// `if` line is a condition on the facts (plugins/broadcast/sports/facts.js), and a turn is `role (tags): words`.
// A number is how excited it is, a mood is voice and face, `col=laugh` is what the other one does.
//
// Chip gets carried away. Dusty pitched for years, eats through every game, and takes a lot more to get going,
// so it means something when he does. Nothing here says what the facts don't: no weather, no last meeting.

const SCORE = { kind: 'grid', id: 'line', title: '{status}', cols: 'byPeriod', left: '{away}', leftColour: '{awayPaint}', right: '{home}', rightColour: '{homePaint}', totals: ['R: {awayScore} | {homeScore}', 'H: {hitsAway} | {hitsHome}'], at: 0.3, for: 0 };
const sides = { left: '{away}', leftColour: '{awayPaint}', right: '{home}', rightColour: '{homePaint}' };
const nicks = { ...sides, left: '{awayNick}', right: '{homeNick}' };
const FLOW = { kind: 'flow', title: 'Who led', list: 'flow', ...nicks, ticks: 'flowTicks', sub: '', side: 'right', at: 0.2, for: 0 };
const SPRAY = { kind: 'plot', title: 'Where they landed', field: 'field', list: 'marks', ...nicks, sub: 'Big marks are home runs', side: 'right', at: 0.2, for: 0 };
const PROFILE = (who, title, more = {}) => ({ kind: 'profile', who, title, name: '', club: '', num: '', stats: [], side: 'right', at: 0.2, for: 0, ...more });
const TWO = { cam: 'wide', frame: 'two', on: ['pbp', 'col'], move: 'drift', cut: 'cut' };
const has = (fact) => ({ fact, op: 'has' }), is = (fact, value) => ({ fact, op: '=', value }), over = (fact, value) => ({ fact, op: '>=', value });

export const DEADBALL = {
  set: 'set_hughson_booth', stingText: 'Deadball', prefix: 'seq_deadball_booth',
  open: {
    name: 'Deadball: the booth, before the first pitch',
    beats: [
      { id: 'hello', shot: { ...TWO, move: 'push', cut: 'sting' }, gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: 'Live from {venue}', at: 0.9, for: 0 }], talk: `
pbp (0.6 happy): Hello from the press box at {venue}! I'm {pbp.name}, {col.name}'s right here, and we've got baseball!
col (0.2 amused): He's been like this since the gates opened.
pbp (0.5 happy pbp=laugh): I have! I really have!

pbp (0.6 happy): It's game night at {venue}! {pbp.name} with you, and next to me, {col.name}.
col (0.25 happy): Evening, everybody. Good to be here.
pbp (0.45): You're excited. I can tell. You sat up straight.
col (0.2 amused): Don't tell anyone.

pbp (0.65 happy spread): Good evening, baseball fans! {pbp.name} and {col.name}, high above the plate at {venue}!
col (0.3 amused): Not that high. I took the stairs and I'm still talking.
pbp (0.45 amused): Barely.

pbp (0.55 happy): Welcome to {venue}, everybody! {awayThe}, {homeThe}, and the best seat in the house. I'm {pbp.name}.
col (0.25): {col.name}. And he took the good chair.
pbp (0.4 amused): I got here first!` },
      { id: 'food', gfx: [{ kind: 'lower', text: '{col.name}', sub: 'Colour, and formerly a pitcher', at: 0.3, for: 6 }], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.2): You want one of these? They gave me two.
pbp (0.35 surprised): Is that a hot dog? We're on the air!
col (0.2 amused): So eat it quietly.

col (0.25 happy): I walked down to the bullpen before. I like to watch them warm up.
pbp (0.35): And? Anybody look sharp?
col (0.25): Everybody looks sharp in the bullpen. That's the trouble with bullpens.
pbp (0.4 laughing): That's true!

col (0.25 amused): You know they've changed the mustard?
pbp (0.4 confused): What was wrong with the old mustard?
col (0.35 annoyed slam): Nothing! That's what I said to the guy!

col (0.2): I still get nervous, you know. Right before the first pitch.
pbp (0.35 surprised): You? You haven't pitched in years.
col (0.25): Doesn't matter. My hand starts sweating. Look.
pbp (0.35 amused): I'll take your word for it.` },
      { id: 'match', if: [has('awayRecord'), has('homeRecord')], gfx: [{ kind: 'versus', title: 'Tonight', left: '{away}', leftScore: '', leftColour: '{awayPaint}', right: '{home}', rightScore: '', rightColour: '{homePaint}', rows: ['Record: {awayRecord} | {homeRecord}', 'Starter: {awayStarter.name} | {homeStarter.name}', 'His ERA: {awayStarter.nums.era} | {homeStarter.nums.era}', 'Strikeouts: {awayStarter.nums.k} | {homeStarter.nums.k}'], side: 'right', at: 0.2, for: 0 }], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'drift', cut: 'cut' }, talk: `
pbp (0.45): {awayThe} come in at {awayRecord}. {homeThe} are {homeRecord}. Who do you like, Dusty?
col (0.25 think): I like {homeThe}. They're sleeping in their own beds.
pbp (0.4 amused): That's your whole reason?
col (0.25): You ever try to pitch after a night on a team bus?

pbp (0.45): {homeThe} at {homeRecord}, and they've got {awayThe} in town at {awayRecord}. What are you looking for?
col (0.3): First inning. I want to see who throws strikes.
pbp (0.4): And if nobody does?
col (0.25 amused): Then get comfortable, because we'll be here all night.

pbp (0.45): Here's how they line up. {awayThe}, {awayRecord}. {homeThe}, {homeRecord}.
col (0.25): I'll take {awayThe} tonight.
pbp (0.45 surprised): On the road? Really?
col (0.35 smug fold): Really. Write it down.
pbp (0.4 amused): I'm writing it down!

pbp (0.5): {away} against {home}! Give me one thing to watch, Dusty.
col (0.3): The bottom of the order. Everybody's ready for the big bats.
pbp (0.4): And it's always the number eight guy that gets you.
col (0.35 annoyed): It was always the number eight guy that got me.` },
      { id: 'star', if: [has('star.name'), has('star.said')], gfx: [PROFILE('star', 'Watch him')], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.35): There's the man I came to see. {star.name}.
pbp (0.5 happy): He's {star.said}! He's been terrific!
col (0.3): Watch his hands. They don't move until the last second. I hated guys like that.
pbp (0.4): How'd you get them out?
col (0.25 amused): I didn't. Somebody caught it.

pbp (0.5 happy): {star.name}, Dusty! He's {star.said}!
col (0.3): Yeah, he's good. You can't throw him anything straight.
pbp (0.4): So what do you throw him?
col (0.3 amused): Four wide ones, and get the next guy.

pbp (0.45): If you're new to the game, this is who you watch tonight. {star.name}.
col (0.3): He's {star.said}. That's no accident.
pbp (0.45): You'd pay to see him?
col (0.35 happy): I'd pay double. And I get in free.

col (0.3): I talked to a pitcher this week who had to face {star.name}.
pbp (0.4): What'd he say?
col (0.3 laughing): Nothing. He just shook his head and went to find a sandwich.` },
      { id: 'arms', if: [has('awayStarter.name'), has('homeStarter.name')], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'drift', cut: 'cut' }, gfx: [PROFILE('homeStarter', 'On the mound')], talk: `
if homeStarter.said has
pbp (0.45): {homeStarter.name} starts for {homeThe}. He's {homeStarter.said}.
col (0.3): I like watching him work. He gets the ball and he goes.
pbp (0.4): No walking around out there.
col (0.25 amused): I walked around plenty. Mostly I was hoping they'd take me out.

pbp (0.45): On the mound tonight, {homeStarter.name} for {homeThe}, and {awayStarter.name} for {awayThe}.
col (0.3): Two guys who want to go deep. You can see it.
pbp (0.4): How can you see it?
col (0.25): Neither of them's looked at the bullpen once.

pbp (0.45): {homeStarter.name} has the ball for {homeThe}. What does he need early?
col (0.3): One easy inning. Three guys up, three guys down, and you can breathe.
pbp (0.4): And if he gives up a run right away?
col (0.3): Then he finds out what kind of night it is.` },
      { id: 'pick', shot: TWO, talk: `
pbp (0.5 amused): All right, Dusty, you have to pick a winner. Come on.
col (0.3 think): Low scoring. One run in it.
pbp (0.5): Low? I say there's ten runs in this game!
col (0.35 amused): You say that every night.
pbp (0.55 laughing): And one night I'll be right!

pbp (0.45): You nervous?
col (0.25): Little bit.
pbp (0.5 happy): Me too! I love this part!
col (0.3 happy): Yeah. Me too.

col (0.3 amused): You've got your lucky pen, I see.
pbp (0.45): Of course I've got it. I'm not calling a game without it.
col (0.3): You had it last week and it went eleven innings.
pbp (0.5 laughing): That's lucky! That's two extra innings, free!` },
      { id: 'go', shot: { cam: 'cam2', frame: 'close', on: ['pbp'], move: 'push', cut: 'cut' }, talk: `
pbp (0.7 happy): Here comes the first batter! {awayThe} and {homeThe}, and it's time to play ball!

pbp (0.65 happy): They're ready, we're ready, and Dusty's nearly finished his hot dog. Play ball!

pbp (0.7 happy point): That's the umpire calling for the first batter. Here we go!

pbp (0.6 happy): Settle in, everybody. {awayThe} and {homeThe}, first pitch, coming right up!
col (0.4 happy): Let's go!` },
    ],
  },
  break: {
    name: 'Deadball: the booth, at the stretch',
    beats: [
      { id: 'score', shot: { ...TWO, cut: 'sting' }, gfx: [SCORE], talk: `
if tied = false
pbp (0.6 happy): Everybody up! It's the seventh-inning stretch at {venue}, and it's {leaderThe} in front! {awayNick} {awayScore}, {homeNick} {homeScore}.
col (0.3): Ooh. Give me a second. My knee's gone to sleep.
pbp (0.45 laughing): Stretch it! That's what it's for!

if tied = true
pbp (0.75 happy): We are all tied up at the stretch! {awayScore} apiece! Can you believe this game?
col (0.45 happy): I haven't sat back once. Look at me. I'm on the edge of the chair.
pbp (0.5 laughing): You are! You're going to fall off it!

if margin >= 5
pbp (0.5): Time for the stretch, and it's been a long night for {trailerThe}. {awayNick} {awayScore}, {homeNick} {homeScore}.
col (0.25): People are getting their coats.
pbp (0.4): Sit back down, folks! There's plenty left!
col (0.25 amused): There's some left.

if margin = 1
pbp (0.65 happy): Stretch time, and it's a one-run game! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.4 happy): This is what you buy the ticket for.
pbp (0.5): My heart's going like you wouldn't believe!` },
      { id: 'sing', gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: '{venue}', at: 0.3, for: 6 }], shot: TWO, talk: `
pbp (0.45 amused): You going to sing tonight, Dusty?
col (0.3): You told me never to sing again.
pbp (0.5 laughing): I did, and I meant it!
col (0.35 amused): Then why are you asking?

col (0.35 happy): I love this bit. Whole place singing.
pbp (0.45): You know all the words?
col (0.3 amused): I know the first line, and then I hum.
pbp (0.45 laughing): That's everybody! That's how the song goes!

pbp (0.45 happy): Look at them all down there! Everybody's on their feet!
col (0.35 happy): There's a kid in the front row standing on his dad's shoulders.
pbp (0.5 happy): Ha! Hello, kid! Good for you!

col (0.3): You going for a walk?
pbp (0.4): I can't leave. What if something happens?
col (0.3 amused): It's a stretch, Chip. The whole idea is nothing happens.` },
      { id: 'lead', if: [is('tied', 'false')], gfx: [FLOW], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
if leadChanges >= 2
col (0.45): Look at that. The lead's changed hands {leadChanges} times.
pbp (0.55 happy): Every time I write the score down I have to cross it out!
col (0.35 amused): Use a pencil.

if wire = true
if margin <= 4
col (0.35): {leaderThe} went in front and they've stayed there. That's this whole game, right there.
pbp (0.45): So how do {trailerThe} get back in it?
col (0.35): Get a man on. Just one. Make the pitcher look over his shoulder.
pbp (0.45): You hated that?
col (0.4): I hated that more than anything!

if margin >= 5
pbp (0.4): It's {leaderThe} by {margin}, Dusty. What do you say to {trailerThe} in that dugout?
col (0.3): Nothing. You leave them alone. They can count.
pbp (0.4): You wouldn't give a speech?
col (0.35 amused): I had a manager who gave speeches. We lost those too.

if margin = 1
col (0.45): One run. One swing and that picture changes.
pbp (0.55): Who's holding on tighter, {leaderThe} or me?
col (0.35 laughing): You. You've bent that pen.

if margin <= 3
pbp (0.45): {leaderThe} have the lead. Are you comfortable with it?
col (0.4): No! No, nobody's comfortable with that. Not in the seventh.
pbp (0.5): So you go right after them?
col (0.4): Right after them. You don't sit on a lead like that.` },
      { id: 'even', if: [is('tied', 'true'), over('flowCount', 1)], gfx: [FLOW], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.45 happy): You couldn't draw it any closer than that. Right back to even.
pbp (0.55 happy): So who wins it?
col (0.4): Whoever's bullpen throws strikes. It's that simple and it's that hard.

pbp (0.55): Tied going to the late innings! Whose spot would you rather be in?
col (0.4): Home side. They get the last swing.
pbp (0.45): But you've got to get there.
col (0.4): Yeah. You've got to get there.

col (0.4): If you're pitching now, you're not thinking about a win. You're thinking about one guy.
pbp (0.45): Just the next guy?
col (0.4): Just the next guy. Then the next guy.` },
      { id: 'hits', if: [over('markCount', 3), has('field')], gfx: [SPRAY], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'drift', cut: 'cut' }, talk: `
pbp (0.45): Here's every hit tonight, and where it came down. {hitsAway} for {awayThe}, {hitsHome} for {homeThe}.
col (0.35 leanin): Look how many dropped in front of somebody. That'll drive a pitcher nuts.
pbp (0.4): You make the pitch you want, and it falls in anyway.
col (0.45 annoyed slam): Every time! Every single time!

if homerCount > 0
pbp (0.5 happy): Have a look at this! Every hit so far, and the big ones left the yard.
col (0.35 amused): I don't like that picture. I've got a few of those with my name on them.
pbp (0.45 laughing): I've seen them! They play them on the board!

pbp (0.45): I love this one. That's the whole field, and every ball that's found grass.
col (0.35): See the gaps? That's where you want it. Nobody can run that far.
pbp (0.45): So why doesn't everybody just hit it there?
col (0.4 laughing): Ha! You go and try it!` },
      { id: 'long', if: [has('longest.feet')], gfx: [{ kind: 'stat', title: 'Longest tonight', value: '{longest.feet}', label: 'feet', sub: '{longest.name}, at {longest.speed} mph', pips: '', colour: '{longest.colour}', side: 'right', at: 0.2, for: 0 }], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'push', cut: 'cut' }, talk: `
pbp (0.7 happy): {longest.feet} feet! {longest.name} hit a ball {longest.feet} feet tonight!
col (0.45 laughing): I heard it. I had my back turned, and I knew.
pbp (0.6 happy): The sound of it! Oh, that was gorgeous!

pbp (0.65 happy holdup): Dusty, tell them about that home run. {longest.name}. {longest.feet} feet!
col (0.45): It got out of here at {longest.speed} miles an hour. You can't even duck.
pbp (0.5 laughing): Did you duck?
col (0.35 amused): I ducked a little.

if longest.feet >= 430
col (0.5 surprised): {longest.feet} feet. That's not a home run, that's a bus ride.
pbp (0.7 laughing): {longest.name}! I thought it was never coming down!
col (0.4): I felt that one in my shoulder. And I didn't throw it.` },
      { id: 'arms', if: [over('strikeouts', 8)], gfx: [{ kind: 'stat', title: 'Strikeouts', value: '{strikeouts}', label: 'already', pips: '{strikeouts}', sub: '', colour: '', side: 'right', at: 0.2, for: 0 }], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.45 happy): {strikeouts} strikeouts! Now that's my kind of game.
pbp (0.45 amused): You old pitchers all stick together.
col (0.35): Somebody has to.

pbp (0.45): {strikeouts} strikeouts already. Is that great pitching or bad swinging?
col (0.4): Great pitching.
pbp (0.4 skeptical): You'd say that no matter what.
col (0.35 laughing): I would, yeah.

col (0.4): {strikeouts} of them have gone down swinging or looking. Nobody's shortening up.
pbp (0.4): With two strikes, just poke it somewhere?
col (0.4): Just poke it! Nobody ever got booed for a single!` },
      { id: 'errs', if: [over('errors', 2)], gfx: [{ kind: 'stat', title: 'Errors', value: '{errors}', label: 'in the field', pips: '{errors}', sub: '', colour: '', side: 'right', at: 0.2, for: 0 }], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'none', cut: 'cut' }, talk: `
col (0.45 annoyed): {errors} errors. Come on! Catch the ball!
pbp (0.4): It's a tricky night out there.
col (0.45 annoyed slam): It's a glove, Chip! It's the same glove he had yesterday!

pbp (0.4): {errors} errors on the board so far.
col (0.4 grimacing): Ooh, I hate that. You get your ground ball, you've done your job, and it goes right through his legs.
pbp (0.4 amused): You sound like that happened to you.
col (0.35): I can tell you his name.` },
      { id: 'star', if: [has('gameStar.name'), over('gameStar.hits', 2)], gfx: [PROFILE('gameStar', 'So far')], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'drift', cut: 'cut' }, talk: `
pbp (0.55 happy): What a night for {gameStar.name}! {gameStar.hitsSaid} already!
col (0.35): He's seeing it big. When it's going like that, it looks like a melon coming in.
pbp (0.4): Did you ever have a night like that?
col (0.35 laughing): I pitched, Chip. I had nights like that happen to me.

col (0.4): How about {gameStar.name}? {gameStar.hitsSaid}.
pbp (0.55 happy): I can't take my eyes off him!
col (0.35): Neither can the pitcher. That's half the trouble.` },
      { id: 'go', shot: TWO, gfx: [SCORE], talk: `
pbp (0.55 happy): All right, stretch is over! We'll hand you to the desk, and then it's back here for the {nextOrd}!
col (0.35 happy): Don't go anywhere.

pbp (0.5): Let's go over to the desk while Dusty finds his other shoe.
col (0.4 laughing): It was here a minute ago!

if tied = true
pbp (0.65 happy): Tied game, late innings, and we're right back after the desk. Don't you dare turn that off!
col (0.4 amused): He'll know if you do.` },
    ],
  },
  cut: {
    name: 'Deadball: a cut to the booth',
    beats: [
      { id: 'slam', if: [is('cut', 'grandslam')], shot: { cam: 'cam1', frame: 'two', on: ['pbp', 'col'], move: 'push', cut: 'cut' }, gfx: [{ kind: 'score', title: 'Grand slam', left: '{away}', leftScore: '{awayScore}', right: '{home}', rightScore: '{homeScore}', sub: '', at: 0.2, for: 0 }], talk: `
pbp (1 happy spread): Grand slam! Grand slam, {cutMan.name}! He emptied the bases!
col (0.7 surprised holdup): Oh my goodness! Oh, that was hit!
pbp (0.9 happy): Four runs on one swing! I can't hear myself think up here!
col (0.6 laughing): I can hear you! They can hear you downtown!

pbp (1 surprised holdup): I don't believe it! {cutMan.name}! All four of them come home!
col (0.6 shocked): He threw it right there. He threw it right there, Chip!
pbp (0.85 happy): And it's {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.5): I've got to sit down.
pbp (0.7 laughing): You are sitting down!` },
      { id: 'slam2', if: [is('cut', 'grandslam')], gfx: [PROFILE('cutMan', 'Grand slam')], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.5): I've been that pitcher. You want the ground to open up.
pbp (0.6 happy): And {cutMan.name}'s been waiting his whole life for that one!
col (0.45 happy): He'll be telling people about that when he's ninety.

pbp (0.65): What did he throw him, Dusty?
col (0.5 grimacing): Middle of the plate! With nowhere to put him!
pbp (0.6): You can't do that!
col (0.5): You can't do that! But you don't do it on purpose!` },
      { id: 'late', if: [is('cut', 'late')], shot: { cam: 'cam1', frame: 'two', on: ['pbp', 'col'], move: 'push', cut: 'cut' }, gfx: [{ kind: 'score', title: '{status}', left: '{away}', leftScore: '{awayScore}', right: '{home}', rightScore: '{homeScore}', sub: '', at: 0.2, for: 0 }], talk: `
if cutTied = true
pbp (0.95 happy spread): We're tied! {cutMan.name} with {cutPlay}, and it's {awayScore} apiece!
col (0.6 happy): Listen to this place! Listen to it!
pbp (0.8 happy): I'm not sitting down again tonight!

if cutTied = true
pbp (0.9 surprised): {cutMan.name}! {cutPlay}! Tie game!
col (0.6 laughing clap): You nearly went out the window!
pbp (0.75 laughing): I nearly did! Hold my jacket next time!

if cutTied = false
pbp (0.95 happy point): There's the lead! {cutMan.name}, {cutPlay}, and {cutMan.teamThe} are in front!
col (0.6 happy): What a time to do it! What a time!
pbp (0.8 happy): {awayNick} {awayScore}, {homeNick} {homeScore}, and it is loud in here!

if cutTied = false
pbp (0.9 happy): {cutMan.name} puts {cutMan.teamThe} on top! Late in the game! Oh, I love this sport!
col (0.55 laughing): Breathe, Chip.
pbp (0.8 laughing): I'll breathe tomorrow!` },
      { id: 'late2', if: [is('cut', 'late')], gfx: [PROFILE('cutMan', 'The big play')], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.45): Now the manager's got a problem. Who do you bring in?
pbp (0.55): Who would you bring in?
col (0.45): My best arm. Right now. Don't save him. Save him for what?

pbp (0.55): What's going through that pitcher's head?
col (0.45): Nothing good. You've got to forget it, and you've got about ten seconds.
pbp (0.5): Could you do that?
col (0.35 amused): I still remember all of mine.

if cutMan.said has
pbp (0.6 happy): {cutMan.name}! He came in {cutMan.said}, and you can see why!
col (0.45): Big players want the bat right then. You can't teach that.` },
      { id: 'back', shot: { cam: 'cam2', frame: 'close', on: ['pbp'], move: 'push', cut: 'cut' }, talk: `
pbp (0.7 happy): Back down to the field! We're not done yet!

pbp (0.65 happy): I've got to get back to work. Here comes the next batter!

pbp (0.65): Let's get back to it before I lose my voice!
col (0.35 amused): Too late.` },
    ],
  },
  end: {
    name: 'Deadball: the booth, how it ended',
    beats: [
      { id: 'final', shot: { ...TWO, cut: 'sting' }, gfx: [SCORE], talk: `
if walkoff = true
pbp (0.95 happy spread): What a finish! A walk-off, and {winnerThe} win it! Did you see that? Did you see that?
col (0.65 laughing): I saw it! You were hitting me on the arm!
pbp (0.8 laughing): I'm sorry! I got excited!
col (0.45 amused): It's going to bruise.

if margin = 1
pbp (0.75 happy): That's the ball game! {winnerThe} win it by one! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.5 happy): Whew! I need a glass of water.
pbp (0.6 laughing): I need about four!

if margin >= 6
pbp (0.55 happy): And that'll do it! {winnerThe} by {margin}! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.3): That was over a while ago. Nice of them to finish it, though.
pbp (0.45 amused): You stayed awake?
col (0.3 amused): Most of it.

if margin >= 2
if margin <= 5
pbp (0.65 happy): It's all over at {venue}! {winnerThe} beat {loserThe}, {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.4 happy): Good ball game. I enjoyed that one.
pbp (0.5 happy): So did I! I always do!

if extras = true
pbp (0.8 happy): We finally have a winner! It took {endedIn}, and it's {winnerThe}!
col (0.45 tired): I've had breakfast, lunch and dinner in this chair.
pbp (0.6 laughing): And you'd do it again tomorrow!
col (0.4 happy): I'd do it again tomorrow.` },
      { id: 'decider', if: [has('decider.name'), has('decider.play')], gfx: [PROFILE('decider', 'The big one')], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'push', cut: 'cut' }, talk: `
if walkoff = true
col (0.6 happy): Bottom of the {decider.inning}, everybody holding their breath, and it's {decider.name}.
pbp (0.8 happy): With {decider.play}! And the whole dugout came out to get him!
col (0.5 laughing): They got him, too. He's lost a shoe.

if walkoff = false
col (0.4): Here's your ball game. {decider.name}, {decider.inning} inning, {decider.play}.
pbp (0.55): And {winnerThe} never gave the lead back!
col (0.4): Never gave it back. That's the hard part, and they did it.

if walkoff = false
pbp (0.55): Where did they win it, Dusty?
col (0.4): Right there. {decider.name} with {decider.play} in the {decider.inning}. After that they were in front for good.
pbp (0.5): Did you know it right then?
col (0.35 amused): No. But I'll tell people I did.

if decider.play = a home run
pbp (0.75 happy): {decider.name}! A home run in the {decider.inning}, and that's the one that won it!
col (0.45): He knew. He stood there and watched it.
pbp (0.55): Wouldn't you?
col (0.45 laughing): I'd still be standing there!` },
      { id: 'story', if: [over('flowCount', 1)], gfx: [FLOW], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'drift', cut: 'cut' }, talk: `
if comebackSaid has
pbp (0.65 happy): Don't forget, {winnerThe} were {comebackSaid} at one point! Look at that climb!
col (0.45): Nobody hung their head. You could see it from up here.
pbp (0.5): Did you think they'd do it?
col (0.4 amused): I had my coat on.

if leadChanges >= 2
pbp (0.6 happy): {leadChanges} lead changes tonight! Back and forth, back and forth!
col (0.4 laughing): I got seasick.

if wire = true
pbp (0.45): {winnerThe} got in front, and that was that. They never let go.
col (0.35): That's how you want to do it. Score early and let everybody relax.
pbp (0.45 amused): I never relax.
col (0.35 laughing): No. No, you don't.

if shutout = true
col (0.5 happy): And {loserThe} never got a man home! That's a shutout!
pbp (0.55 amused): You're grinning, Dusty.
col (0.5 happy): Course I'm grinning! That's beautiful, that is!` },
      { id: 'hits', if: [over('markCount', 5), has('field')], gfx: [SPRAY], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
col (0.35): There's all of them. {hitsAway} hits for {awayThe}, {hitsHome} for {homeThe}.
pbp (0.45): Anything jump out at you?
col (0.35): Yeah. It only takes one of them at the right time.

if homerCount >= 2
pbp (0.6 happy): Look at this! {homersSaid} tonight! They were flying out of here!
col (0.4 amused): It's a bad night to be a baseball.
pbp (0.5 laughing): Or to sit in the bleachers with a cold drink!

pbp (0.45): That's every hit of the night. I could look at that all day.
col (0.35 amused): You're going to put it on your fridge, aren't you?
pbp (0.5 laughing): I've got a whole wall of them!` },
      { id: 'long', if: [has('longest.feet')], gfx: [{ kind: 'stat', title: 'Longest tonight', value: '{longest.feet}', label: 'feet', sub: '{longest.name}, at {longest.speed} mph', pips: '', colour: '{longest.colour}', side: 'right', at: 0.2, for: 0 }], shot: { cam: 'cam2', frame: 'medium', on: ['pbp'], move: 'push', cut: 'cut' }, talk: `
pbp (0.7 happy): And how about this one! {longest.name}, {longest.feet} feet!
col (0.45): I hope nobody parked out there.

pbp (0.65 happy): I'm still thinking about that ball {longest.name} hit. {longest.feet} feet, Dusty!
col (0.4 amused): I know. You've told me three times.
pbp (0.6 laughing): I'll tell you again on the way to the car!

col (0.45 happy): I'll say this for {longest.name}. When he gets hold of one, he gets hold of it.
pbp (0.65 happy): {longest.feet} feet! I nearly swallowed the microphone!` },
      { id: 'stars', if: [has('stars.1.name')], gfx: [{ kind: 'stars', title: 'Best of the night', list: 'stars', row: '{tonight}', limit: 3, side: 'right', at: 0.2, for: 0 }], shot: { cam: 'cam3', frame: 'medium', on: ['col'], move: 'drift', cut: 'cut' }, talk: `
if gameStar.hits >= 2
col (0.45 happy): My man of the night is {gameStar.name}. {gameStar.hitsSaid}. Give him the car.
pbp (0.45 amused): There's no car, Dusty.
col (0.4 surprised): There used to be a car!

pbp (0.55): Who gets your vote tonight?
col (0.4): {gameStar.name}. It's not close.
pbp (0.45): No love for the pitchers?
col (0.4 amused): I love the pitchers. They'll understand.

if gameStar.rbi >= 2
pbp (0.6 happy): {gameStar.name} drove in {gameStar.rbiSaid} tonight! He was everywhere!
col (0.4): Every time you looked up, he was at the plate with somebody on.
pbp (0.5): And he didn't miss!` },
      { id: 'loser', if: [has('loser')], shot: TWO, talk: `
pbp (0.4): Tough one for {loserThe}. What do you tell them?
col (0.3): Go home, eat something, go to bed. There's another game.
pbp (0.4): That's it?
col (0.3): That's it. It's the only good thing about losing. There's another game.

col (0.35): I feel for {loserThe}. I've been in that room.
pbp (0.4): Quiet in there?
col (0.35 amused): You can hear a man unwrap a sandwich.

if margin = 1
pbp (0.45): One run. {loserThe} will be thinking about that one tonight.
col (0.35): All night. You lie there and play every pitch again.
pbp (0.4): Does it help?
col (0.3): Not once.` },
      { id: 'bye', shot: { ...TWO, move: 'pull' }, gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: 'Good night from {venue}', at: 0.3, for: 0 }], talk: `
pbp (0.6 happy): For {col.name}, I'm {pbp.name}. What a night at {venue}! Over to the desk!
col (0.35 happy): Night, everybody.

pbp (0.55 happy): That's all from us! {col.name}, always a pleasure.
col (0.35 amused): You going to finish those peanuts?
pbp (0.55 laughing): Good night, folks! Here's the desk!

pbp (0.6 happy): Thanks for spending your evening with us. We'll do it again next time!
col (0.4 happy): Bring a sweater.
pbp (0.5 amused): Let's go over to the desk!` },
    ],
  },
};
