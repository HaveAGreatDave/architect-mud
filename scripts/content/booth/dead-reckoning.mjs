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
c (0.35 amused): Good evening.`,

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
h (0.55 laughing): I'm thinking of the home runs!`,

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
c (0.4 amused): I stopped writing it down.`,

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
c (0.4 amused): Same thing, Chip. It's the same thing.`,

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
c (0.45 amused): He did his job!`,

  'replay.walkoff': `
h (0.85 happy): Last swing of the night, everybody on their feet, and it's {player}!
c (0.45): Don't blink.
h (0.95 happy): Ball game! {teamThe} win it! Look at that dugout!
c (0.5 laughing): Oh, he's at the bottom of that pile. Poor guy.

h (0.9 happy): A walk-off! {player} sends everybody home!
c (0.45): You know what I like? The guys running in from the bullpen. They've got the farthest to go.
h (0.7 laughing): And they always get there last!`,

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
h (0.5 laughing): Well, up at the top it's {leaderThe}!`,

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
c (0.35 amused): He's going to make a chart. I can see it.`,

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
h (0.6 laughing): For {show}, I'm {host}. Good night!`,
};
