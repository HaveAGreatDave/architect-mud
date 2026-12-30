// Dead Reckoning, Chip and Dusty's Deadball show between games (build-highlight-shows.mjs builds the row).
//
// A pool is conversations in the format of client/shared/sequence.js talkFromText: a blank line starts another,
// `if` asks about what's known (the pool's own tokens, and for a game everything in sports/facts.js), and a turn is
// `role (how): words`, `h` for Chip, `c` for Dusty, `g` for the guest. A number is how excited it is. `card` puts
// up one of CARDS while they talk. {clubThe} is "the Goons", {clubNick} "Goons" and {club} the whole name.
//
// Nothing here says what the game's facts don't.

const sides = { left: '{awayNick}', leftColour: '{awayPaint}', right: '{homeNick}', rightColour: '{homePaint}' };
export const CARDS = {
  flow: { label: 'WHO LED', gfx: [{ kind: 'flow', title: 'Who led', list: 'flow', ...sides, ticks: 'flowTicks', sub: '' }] },
  spray: { label: 'WHERE THEY LANDED', gfx: [{ kind: 'plot', title: 'Where they landed', field: 'field', list: 'marks', ...sides, sub: 'Big marks are home runs' }] },
  star: { label: 'PLAYER OF THE GAME', gfx: [{ kind: 'profile', who: 'gameStar', title: '', name: '', club: '', num: '', stats: [] }] },
  long: { label: 'LONGEST OF THE NIGHT', gfx: [{ kind: 'stat', title: 'Longest of the night', value: '{longest.feet}', label: 'feet', colour: '{longest.colour}', sub: '{longest.name}, {longest.speed} miles an hour off the bat' }] },
  homers: { label: 'HOME RUNS', gfx: [{ kind: 'stat', title: 'Home runs', value: '{homerCount}', label: 'in one game', pips: '{homerCount}', sub: '{awayNick} and {homeNick}' }] },
  whiffs: { label: 'STRIKEOUTS', gfx: [{ kind: 'stat', title: 'Strikeouts', value: '{strikeouts}', label: 'between them', pips: '{strikeouts}', sub: '{awayNick} and {homeNick}' }] },
  arms: { label: 'THE STARTERS', gfx: [{ kind: 'versus', title: 'The starters', left: '{awayStarter.name}', leftColour: '{awayPaint}', right: '{homeStarter.name}', rightColour: '{homePaint}', rows: ['ERA: {awayStarter.nums.era} | {homeStarter.nums.era}', 'Strikeouts: {awayStarter.nums.k} | {homeStarter.nums.k}'] }] },
};

export const POOLS = {
  open: `
h (0.7 happy): Good evening, everybody, and welcome to {show}! I'm {host}!
c (0.3 amused): {cohost}. I'm sitting down for this one.
h (0.55 laughing): You sit down for all of them!

h (0.7 happy): It's {show}! We've got scores, we've got replays, and we've got {cohost}!
c (0.3 happy): In that order.
h (0.55 amused): You're third?
c (0.3 amused): I'm fine with third.

h (0.65 happy): Hello and welcome to {show}! I'm {host}, and I've been looking forward to this all day!
c (0.25): He has. He called me at lunch.
h (0.5 laughing): I had a question!
c (0.3 amused): You didn't. You just said "tonight."

h (0.65 happy): You're watching {show} on KSAB5! {host} with you, and that's {cohost} with the sandwich!
c (0.3): Is it on camera?
h (0.5 laughing): It's on camera!
c (0.3 amused): Then hello from both of us.

h (0.7 happy): Baseball! We've got a whole show of it! I'm {host}!
c (0.3 happy): And I'm {cohost}. Evening.
h (0.55): Is that all you've got for them?
c (0.35 amused): Good evening.

h (0.7 happy): It's {show}! Come on in, get comfortable, we've got baseball!
c (0.3): I'm comfortable.
h (0.55 laughing): Not you! Them!

h (0.65 happy): Hello, everybody! I'm {host}, this is {show}, and {cohostFirst}'s got his good shoes on!
c (0.35 amused): They can't see my shoes.
h (0.55 laughing): I wanted them to know!

h (0.7 happy): Welcome back to {show}! We've been talking baseball for an hour already!
c (0.3): He has. I've been nodding.`,

  'results.intro': `
h (0.6 happy): {games} games today, and we'll show you all of them. Ready?
c (0.3): Go ahead.

h (0.6 happy): Let's get to it. {games} games today!
c (0.3): Did you see all of them?
h (0.5 happy): Every pitch! Did you?
c (0.25 amused): I saw a lot of pitches.

h (0.6): {games} games to get through. Where do you want to start?
c (0.3 amused): The first one?
h (0.55 laughing): The first one it is!

if games = one
h (0.65 happy): Just the one game so far today, so let's take a good look at it!
c (0.3): Take your time. I've got nowhere to be.`,

  'results.yesterday': `
h (0.55): Nobody's finished yet today, so here's yesterday. {games} games.
c (0.3): I liked yesterday.
h (0.5 happy): I loved yesterday!

h (0.55 happy): Today's games are still to come, so we're going back over yesterday's!
c (0.3 amused): Good. I missed the end of one.
h (0.45 surprised): Which one?
c (0.3 amused): I'll know it when I see it.`,

  'results.none': `
h (0.5): No finals to show you yet. It's early.
c (0.3): So what do we do?
h (0.5 amused): We talk!
c (0.3 amused): You talk. I'll sit here.

h (0.5 happy): Nothing in the books yet, folks! Everybody's still tied for first!
c (0.35 amused): And everybody's tied for last.
h (0.45 amused): You had to say it.`,

  final: `
h (0.65 happy): Final from {venue}! {winnerThe} {w}, {loserThe} {l}!
c (0.3): Good win. They needed a couple of big hits and they got them.
h (0.5 happy): Let's see them!

h (0.65 happy): {winnerThe} beat {loserThe}, {score}!
c (0.3): That was a good ball game. I stayed for the whole thing.
h (0.5 amused): You're paid to stay for the whole thing.
c (0.3 amused): I'd have stayed anyway.

h (0.6 happy): It finished {score}, and it's {winnerThe} going home happy!
c (0.3): And {loserThe} going home quiet.
h (0.45): You've been on that bus?
c (0.3): Many times. Nobody touches the radio.

if shutout = true
h (0.7 happy): {winnerThe} shut them out! {score}! {loserThe} never got a man home!
c (0.5 happy): Beautiful. That's beautiful pitching.
h (0.5 laughing): That's the happiest I've seen you all week!
c (0.45 happy): It's a shutout! What do you want?

if comebackFrom >= 3
h (0.75 happy): You've got to see this one! {winnerThe} were {comebackSaid}, and they won it, {score}!
c (0.4): I'd given up on them.
h (0.55 surprised): You said that out loud?
c (0.35 amused): I said it to a man in the elevator.

if extras = true
h (0.65 happy): This one needed {endedIn}! {winnerThe} finally get it done, {score}!
c (0.35 tired): I ran out of peanuts in the tenth.
h (0.5 laughing): That's how he keeps score, folks!

if homerCount >= 5
h (0.75 happy): {homersSaid}! {homersSaid} in one ball game! {winnerThe} win it, {score}!
c (0.35 annoyed): I don't like it. Somebody think of the pitchers.
h (0.55 laughing): I'm thinking of the home runs!

h (0.65 happy): {winnerThe} take it, {score}! Did you see any of this one?
c (0.3): I saw the whole thing. I had a blanket.
h (0.5): Was it any good?
c (0.35 happy): It was a very good blanket.

h (0.65 happy): Put it in the books! {winnerThe} {w}, {loserThe} {l}!
c (0.3): {loserThe} had a couple of chances in there.
h (0.5): They did!
c (0.3): You don't get them back, either.`,

  'final.close': `
h (0.75 happy): One run! One run in it! {winnerThe} {w}, {loserThe} {l}!
c (0.4): I was holding on to the desk.
h (0.6 laughing): I was holding on to you!

h (0.7 happy): {winnerThe} hang on and beat {loserThe}, {score}!
c (0.35): You could feel it in the ninth. Nobody in the place was sitting.
h (0.55 happy): I was standing on my chair!
c (0.35 amused): He was. I've got a picture.

h (0.7 happy): This one went right down to the end! {winnerThe} by a single run, {score}!
c (0.35): If you're {loserThe}, you'll be up all night with that.
h (0.5): Did you use to do that?
c (0.3): I still do. There's one from years ago I'm up with.

if walkoff = true
h (0.9 happy): They won it on the last swing! {winnerThe} walk it off against {loserThe}, {score}!
c (0.5 laughing): Look at them go. Somebody's going to lose a shoe.
h (0.7 laughing): Somebody always loses a shoe!

if extras = true
h (0.7 happy): Nine wasn't enough! {winnerThe} win it in {endedIn}, {score}!
c (0.35 tired): I called home twice.
h (0.55 amused): What'd they say?
c (0.3 amused): They'd gone to bed.

if leadChanges >= 2
h (0.75 happy): {leadChanges} times the lead changed hands! {leadChanges}! And it's {winnerThe} by a run!
c (0.4 amused): I stopped writing it down.

h (0.7 happy): {score}! {winnerThe} by one! I've got no fingernails left!
c (0.35): I walked round the block in the eighth. I couldn't look.`,

  'final.blowout': `
h (0.65 happy): {winnerThe} by {marginSaid}! It finished {score}!
c (0.3): Not much to say to {loserThe} after that one.
h (0.45): What would you say?
c (0.3): "Bus leaves at ten."

h (0.65 surprised): {score}! {winnerThe} beat {loserThe}, {score}!
c (0.3): I looked down to open a bag of chips, and when I looked up it was over.
h (0.5 laughing): How long does it take you to open a bag of chips?
c (0.35 amused): They scored fast, Chip!

h (0.65 happy): Well, this one got away from {loserThe}. {winnerThe} win it, {score}!
c (0.3): You get days like that. You throw your best pitch and they hit it.
h (0.45): What do you do then?
c (0.3 amused): You throw your worst one. They don't expect it.

if homerCount >= 3
h (0.7 happy): {homersSaid} in this one, and {winnerThe} ran away with it, {score}!
c (0.35): The people in the seats out there should've worn gloves.
h (0.5 laughing): Some of them did!`,

  replay: `
h (0.7 happy): Here's the one you want to see! {player}, {whenIn}!
c (0.35): Run that back again. Look at his hands.

h (0.65 happy): Watch {player} here!
c (0.35): He was ready for it. You can see it before it's even thrown.`,

  'replay.grandslam': `
h (0.8 happy): Bases loaded {whenIn}, and here comes {player}! Watch this!
c (0.45): Oh, that's a bad pitch. That's right down the middle.
h (0.9 happy): And that's gone! That's a grand slam!
c (0.45 amused): I told you it was a bad pitch.

h (0.85 happy): A grand slam! {player} hit a grand slam for {teamThe}!
c (0.4): Did you ever see one leave that fast?
h (0.75 happy): I love it! Show it again!
c (0.4 laughing): They're showing it, Chip. It's on.

c (0.4): I want to talk about this pitch.
h (0.7 happy): I want to talk about the grand slam!
c (0.4 amused): Same thing, Chip. It's the same thing.

h (0.9 happy): Bases full, {pitcher} on the mound, and {player} hits it out of here!
c (0.45): Four runs. One swing. I need to lie down.
h (0.75 laughing): You gave up a few of these!
c (0.4 amused): We don't need to go into the number.`,

  'replay.late': `
if tied = true
h (0.75 happy): Now here's {player}, {whenIn}, and {teamThe} need this one badly!
c (0.4): Everybody in the park knew what he was looking for.
h (0.8 happy): And he got it! Tie game!

h (0.75 happy): It's late, it's close, and it's {player} for {teamThe}!
c (0.4): I had a hot dog halfway to my mouth.
h (0.6 laughing): Did you finish it?
c (0.35 amused): In the end.

h (0.7 happy): Look at {player} here, {whenIn}!
c (0.4): You've got to be calm up there. He's calm. Look at him.
h (0.6 laughing): I wasn't calm!`,

  'replay.decider': `
h (0.7 happy): And this is where they won it! {player}, {whenIn}!
c (0.4): That's the one. {otherThe} never got back in front.

h (0.65): Where'd it turn, {cohostFirst}?
c (0.4): Right here. {player}, {whenIn}. Watch.
h (0.7 happy): There it goes!

c (0.35): Here's the play I liked.
h (0.65 happy): {player}! That put {teamThe} in front for good!
c (0.35): No panic. He just did his job.
h (0.5 amused): You could do that with a little more excitement.
c (0.45 amused): He did his job!

h (0.75 happy): {player}, {whenIn}, and this is the one that did it!
c (0.35): I turned to the fella beside me and said "that's the game."
h (0.55): What did he say?
c (0.35 amused): He asked me to sit down.

c (0.35): {pitcher} is going to think about this one all winter.
h (0.7 happy): {player} is going to talk about it all winter!

h (0.7 happy): {scoreThen}, and that's how it changed! {player}!
c (0.35): You can feel it in the park. Everybody gets up at once.
h (0.65 happy): I got up!
c (0.35 amused): You were up anyway.`,

  'replay.walkoff': `
h (0.85 happy): Last swing of the night, everybody on their feet, and it's {player}!
c (0.45): Don't blink.
h (0.95 happy): Ball game! {teamThe} win it! Look at that dugout!
c (0.5 laughing): Oh, he's at the bottom of that pile. Poor guy.

h (0.9 happy): A walk-off! {player} sends everybody home!
c (0.45): You know what I like? The guys running in from the bullpen. They've got the farthest to go.
h (0.7 laughing): And they always get there last!

h (0.9 happy): That's the ball game! {player}! Everybody out of the dugout!
c (0.45): Look at {otherThe} walking off. They don't look back. You never look back.
h (0.7 happy): And {teamThe} are never going to stop jumping!`,

  toss: `
h (0.65 happy): We've got the tape! {playerLast}, {whenIn}!
c (0.35): Oh, good. I wanted to see that again.

h (0.65 happy): Let's have a look at it! Ready?
c (0.3): Let me find my glasses.
h (0.5 laughing): They're on your head!

c (0.35): Have we got pictures?
h (0.65 happy): We've got pictures! Here we go!

h (0.65 happy): Roll it! This is a good one!
c (0.3 amused): You say that about all of them.
h (0.5 happy): They're all good ones!

h (0.6 happy): Here's how {teamThe} did it!
c (0.35): Keep an eye on the pitcher. I always do.

c (0.35): Show them the {playerLast} one.
h (0.65 happy): I was just about to!

h (0.65 happy): To the park! Here's {playerLast}!
c (0.3): I'll be quiet for this.
h (0.5 laughing): You're always quiet!

h (0.6 happy): Where were you for this one?
c (0.35 amused): In line for a pretzel.
h (0.55 laughing): Then you'd better watch it now!`,

  'replay.homer': `
h (0.8 happy): {player} gets into one! Back, back, and it's gone!
c (0.35): He was sitting on that {pitch}. He knew.
h (0.65 happy): {feet} feet, they measured it!

h (0.8 happy): Here's {player}, {whenIn}! Listen to this one come off the bat!
c (0.35): {mph} miles an hour. Poor {pitcher}.
h (0.6 laughing): You always feel for the pitcher!
c (0.35): Somebody's got to.

c (0.35): Watch {pitcher}'s shoulders after he lets this go.
h (0.75 happy): I'm watching the ball! It's gone!
c (0.35 amused): He knew it before you did.

h (0.8 happy): {player}! That's a home run! That's way out of here!
c (0.35): You don't even run on those. You just stand there and look.
h (0.65 laughing): He did stand there!
c (0.35 amused): I'd have said something.

if runs = two
h (0.8 happy): {player} with a man on, and make that two!
c (0.35): That's the walk before it. That's what gets you.
h (0.6): It's always the walk!
c (0.35): It's always the walk.

if runs = three
h (0.85 happy): Two men on, and {player} clears the lot of them! Three-run homer!
c (0.4): That's a bad feeling. You turn round and you've got three fellas to watch go by.

if runs = one
h (0.75 happy): Nobody on, nobody out of his seat, and then {player} does this!
c (0.35): Solo shot. As a pitcher, you can live with those.
h (0.55 amused): You lived with a lot of them!
c (0.35 amused): I lived with a great many.

h (0.75 happy): {player} takes {pitcher} deep, {whenIn}!
c (0.35): Now look at it slow. See his hands? They're so quiet.
h (0.6 happy): And then they're not!

h (0.8 happy): That made it {scoreThen}! {player} for {teamThe}!
c (0.35): I had my eye on a fella in the front row. He dropped his whole dinner.
h (0.6 laughing): Did he catch the ball?
c (0.35 amused): No. He didn't get the ball or the dinner.

c (0.35): Hang on. Let me see where that was.
h (0.75 happy): Right down the middle! {player} doesn't miss those!
c (0.35): Nobody misses those. I wouldn't have missed that.`,

  'replay.bat': `
h (0.7 happy): {player} with a {hit}, and here comes the run!
c (0.35): That's good hitting. He didn't try to do too much.

h (0.7 happy): Here's {player} off {pitcher}, {whenIn}!
c (0.35): He just goes and gets it. Look at that.
h (0.6 happy): And {teamThe} are running!

c (0.35): I like this one. It isn't fancy.
h (0.65 happy): {player}! A {hit}! That brings one in!
c (0.35): Everybody wants the home run. This wins you ball games.

if men has
h (0.7 happy): {men}, and it's {player} coming up!
c (0.35): You need him to hit it somewhere nobody's standing.
h (0.7 happy): He did exactly that!

h (0.7 happy): {scoreThen} after this {hit} from {playerLast}!
c (0.35): {pitcher} made a decent pitch there. Sometimes they hit it anyway.
h (0.55): That must drive you crazy!
c (0.35 amused): I'm sitting here, aren't I?

if hit = double
h (0.75 happy): {player} finds the gap! He's going to be standing up at second!
c (0.35): I'd have needed a taxi.
h (0.6 laughing): You'd have needed a snack!
c (0.35 amused): That too.

if hit = triple
h (0.85 happy): {player} rounds second! He's going! He's going for third!
c (0.45 happy): Triples are the best thing in this game. Everybody's running and nobody knows where.
h (0.7 happy): And he's in there!

if hit = single
h (0.65 happy): Base hit, {player}! The run scores!
c (0.35): Look at that slow. It's just a nice easy swing.
h (0.55): Do you think he was guessing?
c (0.35): He was. He guessed right.`,

  'replay.strikeout': `
c (0.45 happy): This one's mine. I asked for this one.
h (0.65 happy): {player} against {victim}, {whenIn}!
c (0.45 happy): Watch the {pitch}. Goodbye.
h (0.6 laughing): He waved at the screen, folks!

if men has
h (0.7 happy): {men}, two strikes, and {player} needs this one!
c (0.45): Now you find out about a fella.
h (0.75 happy): He got him! Strike three!
c (0.45 happy): There. That's a big-league pitch.

if velo >= 96
h (0.75 happy): {velo} miles an hour! {velo}!
c (0.45 happy): You can't hit what you can't see. {victim} didn't see that.
h (0.6): Did you ever throw that hard?
c (0.35 amused): Downhill.

h (0.7 happy): {player} sits {victim} down with the {pitch}!
c (0.45 happy): Look at it in slow motion. It just falls off the table.
h (0.55 happy): You love this!
c (0.45 happy): I do. I love this.

if looking = yes
h (0.7 happy): He just stood there! {victim} never moved the bat!
c (0.45 happy): What was he supposed to do? That's a perfect pitch.
h (0.6 laughing): He could've swung at it!

c (0.4): You see the catcher there? He didn't even move the glove.
h (0.65 happy): {player} hit it right on the button!
c (0.4 happy): That's the prettiest thing in baseball, right there.`,

  'replay.doubleplay': `
h (0.7 happy): Here's a beauty! Two for the price of one!
c (0.35): One, and two. That's a pitcher's best friend.
h (0.55 happy): I thought I was your best friend!
c (0.35 amused): You're up there.

h (0.7 happy): On the ground, there's one, and there's two! {teamThe} turn it!
c (0.4 happy): Nice and quick. Look at those feet at second base.

c (0.35): {pitcher} was in a lot of trouble here.
h (0.7 happy): And then he wasn't!
c (0.35): One pitch. You go from sweating to sitting down.

h (0.7 happy): {player} hits it right at them! Double play!
c (0.35): He hit it well, too. That's just mean.
h (0.55): Do you feel bad for him?
c (0.35): He's a hitter. No.`,

  'replay.catch': `
h (0.8 happy): Look at this! Look at the {fielder}! He got it!
c (0.45 happy): Oh, my goodness.
h (0.7 happy): {victim} can't believe it!
c (0.4): I can't either, and I've seen it four times.

if how = diving
h (0.8 happy): He's never getting there! He dives! He's got it!
c (0.45 happy): That's a clean shirt gone.
h (0.65 laughing): Worth it!

if wall has
h (0.85 happy): That ball's gone! It's gone! It's in his glove!
c (0.45 laughing): He took it right off the shelf!
h (0.75 happy): {victim} was already in his trot!
c (0.4): Then he had to trot somewhere else.

if ground has
h (0.75 happy): Hot shot to the {fielder}, and down he goes to get it!
c (0.4 happy): Now watch him get up. That's the hard part.
h (0.55): Getting up?
c (0.35 amused): It is for me.

c (0.4): If I'm that pitcher, I'm buying the {fielder} a steak.
h (0.75 happy): Look at it slow! He's flat out!
c (0.4 happy): Two steaks.

if how = reaching
h (0.75 happy): He's running out of room! He reaches over the rail, and he's got it!
c (0.4 laughing): He nearly got somebody's popcorn too.
h (0.6 laughing): Show some respect for the popcorn!`,

  'replay.steal': `
h (0.75 happy): There he goes! {player} takes off for {base}!
c (0.4): Watch his first step. That's where you steal it.
h (0.7 happy): Safe! And it isn't close!

h (0.7 happy): {player} has been thinking about it, and now he's going!
c (0.35): The pitcher didn't look over. You've got to look over.
h (0.65 happy): He's in there! That's {base} base!

c (0.4): I never could hold a runner. Drove me crazy.
h (0.7 happy): Nobody's holding this one! {player} slides in safe!
c (0.4 amused): Oh, now I'm mad all over again.`,

  'replay.caught': `
h (0.7 happy): {player} is off! And he's in trouble!
c (0.45 happy): Out by a mile. What a throw.
h (0.6 laughing): Long walk back to the dugout!

c (0.4): He got greedy here.
h (0.7 happy): {player} tries it, and they've got him!
c (0.4 happy): I like that. I like that a lot.

h (0.7 happy): {player} thinks he can make it! What do you think?
c (0.4): I think he's out.
h (0.65 laughing): You've seen it already!
c (0.35 amused): I thought so the first time too.`,

  'react.homer': `
h (0.65 happy): I could watch that all day!
c (0.35 amused): You have been. You had it on in the car.

h (0.65 happy): What do you throw him next time?
c (0.35): The rosin bag.

c (0.35): I gave one up like that. Fella still sends me a card.
h (0.6 surprised): What's it say?
c (0.35 amused): "Thanks again."

h (0.6 happy): How far do you think that would've gone with the wind behind it?
c (0.35): Somebody's kitchen.

h (0.65 happy): Do you ever just want to grab a bat?
c (0.35): I hit one home run. My whole life. One.
h (0.65 surprised): You never told me that!
c (0.35 amused): I'm telling you now. It was a good day.`,

  'react.bat': `
c (0.35): That's how you win. Little things like that.
h (0.55 happy): It didn't look little to me!

h (0.6 happy): Was that a good pitch or a bad pitch?
c (0.35): Good pitch. Better swing.
h (0.55): That's kind of you!
c (0.35 amused): I'm in a good mood.

h (0.6 happy): He looks so relaxed up there!
c (0.35): He isn't. Nobody is. You just get good at hiding it.`,

  'react.strikeout': `
h (0.6 happy): You've gone all misty!
c (0.4 happy): I've got something in my eye.
h (0.55 laughing): It's a strikeout, folks! He's crying at a strikeout!

c (0.4 happy): I'd like that one framed.
h (0.55 happy): Where would you put it?
c (0.35): Over the stove. I'm there the most.

h (0.6): What do you say to the hitter after that?
c (0.35): Nothing. You look at the sky. Drives them nuts.`,

  'react.catch': `
h (0.65 happy): How do you even practise that?
c (0.35): You fall down a lot.

c (0.4): I had a fella behind me who could do that. I sent his kids birthday presents.
h (0.6 laughing): You did not!
c (0.35): Every year!

h (0.65 happy): Would you have dived for it?
c (0.35 amused): I'd have pointed at it.`,

  'react.doubleplay': `
h (0.6 happy): That's so quick! How do they do that?
c (0.35): They don't think. The minute you think, you throw it in the seats.

c (0.35): I'd have hugged every one of them.
h (0.55 laughing): You did use to hug everybody!
c (0.35 amused): It was a friendly club.`,

  react: `
h (0.6 happy): Isn't that great? I think that's great!
c (0.35 amused): I can tell.

c (0.35): Good ball game, that one.
h (0.55 happy): You enjoyed yourself!
c (0.35): I did. I had two hot dogs.

h (0.6 happy): Did you ever do anything like that?
c (0.35): No. I watched somebody do it, though. Good seat.`,

  'top.intro': `
h (0.7 happy): It's the plays of the day! {count} of them, best one last!
c (0.35): Did I get a vote?
h (0.55 laughing): You were asleep!
c (0.35 amused): I was resting.

h (0.7 happy): Time for the countdown! The {count} best plays we've got!
c (0.35): Is there a strikeout in it?
h (0.55 amused): You'll have to wait and see!

h (0.7 happy): {count} plays, and I've had a terrible time putting them in order!
c (0.35): He called me twice.
h (0.55 laughing): You didn't pick up!
c (0.35 amused): I know.`,

  'top.call': `
h (0.7 happy): Number {rank}!

h (0.7 happy): In at number {rank}!

c (0.35): Number {rank}. I like this one.

h (0.7 happy): Here's number {rank}!

if rank = one
h (0.85 happy): And number one! Here it is!

if rank = one
c (0.4 happy): Number one. We didn't argue about this one.

c (0.35): Number {rank}. I'd have moved it up.

h (0.65 happy): And at {rank}, take a look at this!`,

  banter: `
c (0.3): Have you tried the new vending machine?
h (0.5): No! Is it good?
c (0.35 annoyed): It took my money.
h (0.5 laughing): So that was you banging on it!

h (0.55 happy): What've you got in the bag?
c (0.3): Nothing.
h (0.5 amused): It smells like onions!
c (0.35 amused): It's an onion thing.

c (0.3): I fell asleep on the bus this morning.
h (0.5): Did you miss your stop?
c (0.3): No. I got on at the wrong one.

h (0.5): Do you still throw a ball around?
c (0.3): With my grandson. He's six.
h (0.55 happy): How's he look?
c (0.3 amused): Better than me.

c (0.3): Is it cold in here?
h (0.5): I'm fine!
c (0.3): I'm going to put my coat on.
h (0.5 laughing): You're on television!

h (0.55 happy): My neighbour says hello! She says you've got a lovely voice!
c (0.35 surprised): Does she?
h (0.5 amused): She's eighty-four!
c (0.35 happy): Tell her thank you.

h (0.5): You ever keep anything from your playing days?
c (0.3): My glove. My knee brace.
h (0.5 amused): You're wearing the knee brace!
c (0.3): I am.

c (0.35): They've stopped doing the soup downstairs.
h (0.45 surprised): Which soup?
c (0.35 sad): The good soup.
h (0.45): I'm sorry, {cohostFirst}.

h (0.55 happy): I got a parking ticket right outside the building!
c (0.3): By the hydrant?
h (0.5): There's a hydrant?
c (0.35 amused): There's a hydrant, Chip.

h (0.5): What time did you get up today?
c (0.3): Five.
h (0.5 surprised): Why?
c (0.3): I don't know. It just happens now.

c (0.3): I read your column.
h (0.55 happy): You did? What did you think?
c (0.3): There's two Ts in "committed."
h (0.5 laughing): That's what you got out of it?

h (0.55 happy): I'm thinking of growing a moustache!
c (0.3): Don't.
h (0.5): You didn't even think about it!
c (0.35 amused): I thought about it very fast.`,

  why: `
card flow
if leadChanges >= 2
h (0.6 happy): Look at this thing! Back and forth, back and forth!
c (0.35): {leadChanges} lead changes. I had to sharpen my pencil.
h (0.5 laughing): He keeps score in pencil, folks!
c (0.35): What do you use?
h (0.5 amused): I just yell.

card flow
if wire = true
c (0.3): See that? {winnerThe} got in front early and that's where they stayed.
h (0.5): Not once did {loserThe} catch them!
c (0.3): If you're the pitcher, that's a nice night. You can breathe.

card flow
if comebackFrom >= 2
h (0.65 happy): Look how far back {winnerThe} were! They were {comebackSaid}!
c (0.35): You play one inning. That's all. Then you play another one.
h (0.5): Is that what you'd tell them?
c (0.3 amused): I'd tell them to get some runs.

card spray
if markCount >= 8
if homerCount >= 1
c (0.35): Look where everything landed. This is every hit in the game.
h (0.55): And the big ones are the home runs!
c (0.35): The big ones are where somebody's getting a talking-to.

card spray
if markCount >= 8
h (0.6 happy): This is my favorite chart! Every hit, right where it came down!
c (0.35): There's a lot of green out there nobody hit it to.
h (0.5): What does that tell you?
c (0.3 amused): Stand somewhere else.

card long
if longest.feet >= 380
h (0.75 happy): {longest.feet} feet! {longest.name} hit one {longest.feet} feet!
c (0.35): That's a long walk to go and get it.
h (0.6 happy): {longest.speed} miles an hour off the bat!
c (0.35 amused): I drive slower than that.

card long
if longest.feet >= 400
c (0.4): I want to show everybody how far this ball went.
h (0.75 happy): {longest.name}! {longest.feet} feet!
c (0.4): Somebody was having a nice beer out there.
h (0.6 laughing): Not anymore!

card homers
if homerCount >= 4
h (0.7 happy): Count them with me! {homersSaid}!
c (0.3 annoyed): I'd rather not.
h (0.55 laughing): He's a pitcher, everybody! It hurts him!
c (0.35 annoyed): It does! It really does!

card whiffs
if strikeouts >= 14
c (0.45 happy): Now this. This is my kind of number. {strikeouts} strikeouts.
h (0.55 happy): Look at you! You're beaming!
c (0.45 happy): {strikeouts}, Chip! You know how many bats got thrown in that dugout?

card star
if gameStar.homers >= 1
h (0.7 happy): My player of the game is {gameStar.name}! {gameStar.hitsSaid}, {gameStar.homersSaid}!
c (0.35): Good pick. I'd have gone with him too.
h (0.5 happy): We agree! Write it down!
c (0.3 amused): It won't happen twice.

card star
if gameStar.rbi >= 1
c (0.35): Tell you who I liked. {gameStar.name}, for {gameStar.teamThe}.
h (0.55 happy): {gameStar.hitsSaid}, and he drove in {gameStar.rbiSaid}!
c (0.35): He's the guy you don't want to see coming up. I'd have walked him.
h (0.5 amused): You'd have walked everybody!

card arms
if awayStarter.name has
if homeStarter.name has
c (0.35): Can we talk about the starters?
h (0.45 amused): I knew you'd ask.
c (0.35): {awayStarter.name} for {awayThe}, {homeStarter.name} for {homeThe}. Those two went right at people.
h (0.5 happy): He's leaning forward, folks. That's how you know he likes it.`,

  table: `
h (0.6 happy): Here's how it all stacks up! {leaderThe} on top, {leaderRecord}!
c (0.3): {secondThe} are next, and they've got some catching up to do.
h (0.45): Can they?
c (0.3): Sure. They've got to win, and somebody's got to help them.

h (0.6): Let's look at the table. {leaderThe} lead it, {leaderRecord}.
c (0.3): And down at the bottom, {lastThe}. {lastRecord}.
h (0.45): Anything nice to say about them?
c (0.3 amused): Their uniforms are clean.

c (0.3): I always read this thing from the bottom up.
h (0.45 surprised): Why?
c (0.3 amused): That's where I usually was.
h (0.5 laughing): Well, up at the top it's {leaderThe}!

c (0.3): Who's winning?
h (0.6 happy): {leaderThe}! {leaderRecord}!
c (0.3): Who was winning last time I asked?
h (0.5 laughing): You ask me every day!`,

  'table.close': `
if gap != no
h (0.7 happy): Look how tight that is! {leaderThe} first, {secondThe} right behind them!
c (0.35): {gap} {unit} between them. That's one good weekend.
h (0.55 happy): Or one bad one!

h (0.65 happy): Oh, I like this table! {leaderThe} and {secondThe}, neck and neck!
c (0.3): Don't tell {leaderThe}. They'll get nervous.
h (0.45 amused): They watch the show, you know.
c (0.35 surprised): Do they? Hi, fellas.`,

  leaders: `
h (0.65 happy): Who's hitting it out? {player} leads the way, {stat}!
c (0.35): You know what I'd throw him?
h (0.5): What?
c (0.35 amused): Ball four.

h (0.65 happy): Top of the list, {player}! {stat}!
c (0.3): He's seeing it like a beach ball right now.
h (0.5): Does that really happen?
c (0.3): It does. I've been the one throwing the beach ball.

if second has
h (0.6 happy): {player} is out in front with {stat}, and {second} is chasing him!
c (0.3): {secondStat}. That's not far off.
h (0.5 happy): We've got a race!
c (0.35 amused): He's going to make a chart. I can see it.

h (0.65 happy): Look who's on top! {player}, with {stat}!
c (0.3): I pitched to a fella like that. You walk him and you say sorry to the next guy.
h (0.5 laughing): You apologised?
c (0.3): It's polite.`,

  'story.intro': `
h (0.6 happy): Let's go round the league! What's caught your eye?
c (0.3): A few things. Let me find my napkin.
h (0.5 laughing): He writes it on a napkin!

h (0.55): All right, who are we talking about?
c (0.3): I've got a list.

c (0.35): Can I bring something up?
h (0.5 happy): Please!`,

  'story.hot': `
h (0.7 happy): {n} in a row! {clubThe} have won {n} in a row!
c (0.35): You don't want to play them right now.
h (0.55): How do you stop a team like that?
c (0.35 amused): Rain.

c (0.35): {clubThe}. {n} straight.
h (0.65 happy): They're flying! What's the secret?
c (0.35): When you're winning, you don't change anything. Same socks, same seat on the bus.
h (0.55 surprised): The same socks?
c (0.35 amused): You sit up front with the driver.

h (0.7 happy): Nobody can beat {clubThe}! That's {n} straight!
c (0.35): Somebody will.
h (0.5 laughing): You're no fun!`,

  'story.cold': `
h (0.45): It's not going well for {clubThe}. {n} straight losses.
c (0.3): No. And you start pressing. You try to hit it all back in one swing.
h (0.45): So what do you do?
c (0.3): Bunt. Get on base. Get somebody laughing.

c (0.3): I feel for {clubThe}.
h (0.45): {n} losses in a row.
c (0.3): I lost eight in a row once. My own dog wouldn't look at me.
h (0.5 laughing): He would not!
c (0.35 laughing): Looked at the wall!

h (0.45 sad): {n} in a row {clubThe} have dropped now.
c (0.3): One win fixes it. It always does.
h (0.5 happy): Then let's hope it's tomorrow!`,

  'story.surge': `
h (0.65 happy): Don't look now, but {clubThe} have won {w5} of their last five!
c (0.35): I looked. They're playing good ball.
h (0.5): Did you see it coming?
c (0.3 amused): Nobody saw it coming. I don't think they did.

c (0.35): Remember when we said {clubThe} were finished?
h (0.45 surprised): I never said that! You said that!
c (0.35 amused): Well, they've won {w5} of five, so one of us was wrong.`,

  'story.slide': `
h (0.45): What's happened to {clubThe}? {w5} of their last five.
c (0.3): It's nothing you can point to. A ball drops here, a call goes there.
h (0.45): You sound worried.
c (0.3): I'd be worried.

c (0.3): {clubThe} look tired to me.
h (0.5): They were so good to start the month!
c (0.3): So was I, every year.`,

  'story.race': `
if gap != no
h (0.7 happy): What a race! {clubThe} and {otherThe}, {gap} {unit} between them!
c (0.35): I wouldn't want to pick it.
h (0.55 happy): Pick it!
c (0.35 amused): {clubThe}. No. Ask me tomorrow.

c (0.35): {clubThe} and {otherThe}. That's the one I'm watching.
h (0.6 happy): Me too! Every night I check the one, then I check the other!
c (0.3 amused): So do they. Trust me.

h (0.65 happy): {clubThe} are {record}, {otherThe} are {otherRecord}! It doesn't get closer than that!
c (0.35): It might, by the weekend.`,

  'story.runaway': `
h (0.6 happy): Can anybody catch {clubThe}? They're {gap} {unit} clear!
c (0.3): You'd need a ladder.

c (0.3): {clubThe} are {gap} {unit} up on everybody.
h (0.5): Is it over?
c (0.35): Don't say that! Don't ever say that!
h (0.5 surprised): What? What did I do?
c (0.35 amused): Now it isn't over.`,

  'story.basement': `
h (0.45): Down at the bottom, it's {clubThe}. {record}.
c (0.3): You still have to show up. You still get dressed and go out there.
h (0.5 happy): And the fans still come!
c (0.3 amused): Some of them bring a book.

c (0.3): {clubThe} have got {wins} wins.
h (0.5): Come on, give them something to feel good about!
c (0.35): Good parking.
h (0.5 laughing): Good parking!`,

  'story.rivalry': `
h (0.65 happy): {clubThe} and {otherThe}! {met} times they've played this month, and I want more!
c (0.35): And they do not send each other cards.

c (0.35): You want to see two teams that can't stand each other?
h (0.65 happy): Always!
c (0.35): {clubThe} and {otherThe}. {met} games, and I don't think anybody's shaken hands yet.`,

  'story.upset': `
h (0.7 surprised): How about {clubThe}? They beat {otherThe}, {score}!
c (0.35): I had to check the board twice.
h (0.6 happy): That's why you play the games!

c (0.35): Biggest surprise for me was {clubThe} beating {otherThe}.
h (0.65 happy): {score}! Who saw that coming?
c (0.35 amused): {clubThe}, I hope.`,

  'guest.reporter': `
h (0.6 happy): Look who's here! It's {guest}! What are you hearing?
g (0.35): People round {clubThe} are nervous. Nobody says so, but nobody's sitting still either.
c (0.3): That's how you tell. Legs going under the table.
g (0.35 amused): All of them. The table was moving.

h (0.6 happy): {guest} joins us! You were in the clubhouses today?
g (0.35): All day. Everybody's sore, everybody's hungry, and nobody would talk to me until they'd eaten.
c (0.35 happy): What'd they have?
h (0.5 laughing): That's your question?
c (0.35 amused): That's my question.`,

  'guest.reporter.hot': `
h (0.6 happy): {guest}, you were with {clubThe} today! {n} wins in a row! What's it like in there?
g (0.4 amused): Loud. They've got the same song on. They won't let anybody turn it off.
c (0.35): Good. You don't touch the song.
h (0.5 happy): Is it a good song?
g (0.4 laughing): It is not.`,

  'guest.reporter.cold': `
h (0.5): {guest}'s here. You've been round {clubThe}. How are they?
g (0.35): Quiet. I asked for five minutes and got about one.
c (0.3): What'd they say?
g (0.35): "We've got to play better."
c (0.3): Well. They're right.`,

  'guest.reporter.race': `
h (0.6 happy): {guest}, tell us about this race! {clubThe} and {otherThe}!
g (0.4 amused): They both told me they don't look at the standings.
c (0.35 amused): They all look at the standings.
g (0.4 laughing): It was on the wall behind him!`,

  'guest.former': `
h (0.65 happy): We've got company! {guest} is here! {guestRole}! Welcome!
g (0.4 happy): Thanks for having me. Is that sandwich spoken for?
c (0.35): It is.
g (0.35 amused): I had to ask.
h (0.5): What do you make of {clubThe} this month?
g (0.4): They hit. I like anybody who hits.

h (0.65 happy): It's {guest}! How are you?
g (0.4 amused): My knees hurt, my back hurts, and I had a great time today.
c (0.35): You miss it?
g (0.4): Every day. Then I try to get off the couch.
h (0.5 laughing): You and {cohostFirst} should start a club!

h (0.6 happy): {guest}'s in the studio! Is the game faster than it was?
g (0.4): Oh, much faster. I watch them and I get tired.
c (0.35): I get hungry.
g (0.4 laughing): You were always hungry!`,

  'guest.former.hot': `
h (0.65 happy): {guest} is with us! {clubThe} have won {n} straight. What does that feel like?
g (0.45 happy): You can't wait to get to the park. You're there three hours early.
c (0.35): I was never three hours early for anything.
g (0.4 laughing): I know! I used to wait for you!`,

  'guest.former.cold': `
h (0.5): {guest}, {clubThe} have lost {n} in a row. What do you tell them?
g (0.4): Go out to dinner. All of you. Nobody mentions baseball.
c (0.35 happy): That's good advice.
h (0.5 laughing): He just heard "dinner!"`,

  'guest.player': `
h (0.65 happy): On the line with us, {player} of {teamThe}! Can you hear us?
g (0.45): I can hear you. It's pretty loud in here!
c (0.35): Take us through it. You're up {whenIn}. What are you thinking?
g (0.45 amused): Honestly? Don't trip.
h (0.6 laughing): Well, you didn't trip!

h (0.65 happy): We've got {player} on the phone! What a day you had!
g (0.45 happy): Thank you! I'm still shaking!
c (0.35): You eaten yet?
g (0.4 surprised): No?
c (0.35): Go and eat.
h (0.5 laughing): Thanks for calling in!`,

  'ahead.intro': `
h (0.6 happy): Don't go anywhere, because there's more baseball! {games} games to tell you about!
c (0.3): I'll get my coat.

h (0.6 happy): So what's next? Let's have a look!
c (0.3): Give me the good one first.`,

  ahead: `
h (0.6 happy): {when}, it's {awayThe} at {homeThe}!`,

  'ahead.first': `
h (0.6 happy): {when}, {awayThe} are at {homeThe}, and it's the first time they've met this month!
c (0.3): I like a first meeting. Nobody's mad yet.

h (0.6): {when}, it's {awayThe} at {homeThe}. They haven't seen each other yet this month.
c (0.3): {awayRecord} against {homeRecord}. That should be a good one.`,

  'ahead.rematch': `
if aw != nothing
if hw != nothing
h (0.6 happy): {when}, {awayThe} go back to work against {homeThe}! They've met {met} times already!
c (0.3): {aw} wins to {hw}. They know each other pretty well by now.
h (0.5 amused): Maybe too well!

h (0.6 happy): {when}, {awayThe} are back at it against {homeThe}!
c (0.3): I saw the last one. I'd watch that again.
h (0.5 happy): You will!

h (0.65 happy): Here we go again! {awayThe} at {homeThe}, {when}!
c (0.3): Somebody's going to remember something from last time.
h (0.5): Do pitchers remember?
c (0.35 amused): Pitchers write it down.`,

  'ahead.final': `
h (0.85 happy): This is the one! The final! {awayThe} against {homeThe}, {when}!
c (0.45 happy): Whole month comes down to that.
h (0.75 happy): Are you nervous? I'm nervous!
c (0.4 happy): I'm not playing, Chip. But yeah. I'm nervous.`,

  'ahead.pick': `
h (0.5): Who've you got?
c (0.3): {pickThe}.
h (0.5): Any reason?
c (0.3 amused): I had a feeling on the stairs.

h (0.5 happy): Give me a winner!
c (0.3): {pickThe}. By a run.
h (0.5 surprised): That's very exact!
c (0.3 amused): I'm very confident and I'm usually wrong.

c (0.3): I'll say {pickThe}.
h (0.55 happy): I had the other ones!
c (0.35): Loser buys lunch.
h (0.5 laughing): You always say that and I always buy lunch!`,

  'ahead.story.hot': `
c (0.35): Watch {clubThe} in that one. They've won {n} in a row.
h (0.6 happy): Let's see if anybody can slow them down!`,
  'ahead.story.cold': `
c (0.3): {clubThe} need that one. {n} losses in a row.
h (0.5): They've got to win sometime!
c (0.3): You'd think so.`,
  'ahead.story.rivalry': `
c (0.35): {clubThe} and {otherThe}. If you're going, get there early.
h (0.55 happy): For the seats?
c (0.35 amused): For the arguing.`,
  'ahead.story.race': `
if gap != no
h (0.6 happy): And with {gap} {unit} in it at the top, that's a big one for {clubThe}!
c (0.35): They're all big ones now.`,

  close: `
h (0.6 happy): That's all we've got! For {cohost}, I'm {host}. Thanks for watching {show}!
c (0.3 happy): Night, everybody. Eat something.

h (0.6 happy): And that's {show}! I could do another hour!
c (0.3 amused): I couldn't.
h (0.55 laughing): Good night, everybody!

h (0.6 happy): We're out of time! {cohostFirst}, any last words?
c (0.3): I'd like to thank the lady who does the sandwiches.
h (0.6 laughing): For {show}, I'm {host}. Good night!

h (0.6 happy): That's our time! Thanks for having us in your living room!
c (0.3 amused): Nice couch.
h (0.55 laughing): Good night from {show}!

h (0.6 happy): We've got to go! {cohostFirst}'s putting his coat on!
c (0.3): My bus is in six minutes.
h (0.55 laughing): Good night, everybody! This was {show}!`,
};
