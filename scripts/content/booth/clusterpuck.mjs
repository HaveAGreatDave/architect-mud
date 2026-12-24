// Tug Brennan and Rennie Gault on camera on the Gardens' gantry (build-booth-shows.mjs builds the rows). The
// format and the rules are deadball.mjs's.
//
// Tug is loud from the first word and proud of a jacket everybody else hates. Rennie was a defenceman, talks
// in short sentences, and gets louder the more somebody hits somebody. When a player's killed they both stop
// joking.

const sides = { left: '{away}', leftColour: '{awayPaint}', right: '{home}', rightColour: '{homePaint}' };
const SCORE = { kind: 'grid', id: 'line', title: '{status}', cols: 'byPeriod', ...sides, totals: ['T: {awayScore} | {homeScore}', 'S: {shotsAway} | {shotsHome}'], at: 0.3, for: 0 };
const nicks = { ...sides, left: '{awayNick}', right: '{homeNick}' };
const FLOW = { kind: 'flow', title: 'Who led', list: 'flow', ...nicks, ticks: 'flowTicks', sub: '', side: 'right', at: 0.2, for: 0 };
const SHOTS = { kind: 'plot', title: 'Shots on net', field: 'field', list: 'marks', ...nicks, sub: 'Big marks are goals', side: 'right', at: 0.2, for: 0 };
const PROFILE = (who, title) => ({ kind: 'profile', who, title, name: '', club: '', num: '', stats: [], side: 'right', at: 0.2, for: 0 });
const REPLAY = (title, sub) => ({ kind: 'monitor', source: 'feed', tag: 'Replay', title, sub, colour: '', side: 'right', at: 0, for: 0 });
const STAT = (title, value, label, sub = '', pips = '', colour = '') => ({ kind: 'stat', title, value, label, sub, pips, colour, side: 'right', at: 0.2, for: 0 });
const NOW = (title) => ({ kind: 'score', title, left: '{away}', leftScore: '{awayScore}', right: '{home}', rightScore: '{homeScore}', sub: '', at: 0.2, for: 0 });
const TWO = { cam: 'wide', frame: 'two', on: ['pbp', 'col'], move: 'drift', cut: 'cut' };
const ON = (role, move = 'drift', frame = 'medium') => ({ cam: role === 'pbp' ? 'cam2' : 'cam3', frame, on: [role], move, cut: 'cut' });
const has = (fact) => ({ fact, op: 'has' }), is = (fact, value) => ({ fact, op: '=', value }), over = (fact, value) => ({ fact, op: '>=', value });

export const PUCK = {
  set: 'set_slush_booth', stingText: 'Cluster Puck', prefix: 'seq_cphl_booth',
  open: {
    name: 'Cluster Puck: the booth, before the puck drop',
    beats: [
      { id: 'hello', shot: { ...TWO, move: 'push', cut: 'sting' }, gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: 'Live from {venue}', at: 0.9, for: 0 }], talk: `
pbp (0.75 happy spread): Good evening, hockey fans! We are live at {venue}, and it is loud! I'm {pbp.name}!
col (0.35 amused): {col.name}. I'm the one sitting next to him.
pbp (0.6 laughing): Lucky you!

pbp (0.7 happy): Hello, hello, hello! {pbp.name} and {col.name} with you from {venue}!
col (0.35): You can stop shouting, Tug. They gave you a microphone.
pbp (0.65 laughing): I'm not shouting! This is how I talk!

pbp (0.7 happy): It's hockey night at {venue}! {awayThe}, {homeThe}, and yours truly, {pbp.name}!
col (0.35 happy): And me.
pbp (0.6 happy): And {col.name}! I was getting to you!` },
      { id: 'jacket', shot: ON('col'), gfx: [{ kind: 'lower', text: '{col.name}', sub: 'Colour, and formerly a defenceman', at: 0.3, for: 6 }], talk: `
col (0.35 skeptical): What is that jacket?
pbp (0.6 happy col=stare): You like it?
col (0.35): I didn't say that. I asked what it is.

col (0.35 amused): New jacket?
pbp (0.55 happy adjust): Brand new! The guy said it was the only one they had.
col (0.4 laughing): I'll bet he did!

col (0.3): My knee hurts. It's going to be a rough one tonight.
pbp (0.5 confused): Your knee can tell?
col (0.35): It's never been wrong. It's been broken, but it's never been wrong.

pbp (0.5 happy): Did you get down to the rink this morning?
col (0.35): Yeah. I watched them skate. One of them had stitches from yesterday and two new ones.
pbp (0.5 grimacing): From practice?
col (0.35 amused): From breakfast, I think.` },
      { id: 'match', if: [has('awayRecord'), has('homeRecord')], shot: ON('pbp'), gfx: [{ kind: 'versus', title: 'Tonight', ...sides, leftScore: '', rightScore: '', rows: ['Record: {awayRecord} | {homeRecord}', 'In net: {awayGoalie.name} | {homeGoalie.name}'], side: 'right', at: 0.2, for: 0 }], talk: `
pbp (0.6 happy): {awayThe} are {awayRecord}! {homeThe} are {homeRecord}! What do you want to see, Rennie?
col (0.4): Somebody finish a check in the first minute. Set the tone.
pbp (0.55): And if nobody does?
col (0.4 annoyed): Then I'll go down there!

pbp (0.6): {homeThe} at {homeRecord}, hosting {awayThe} at {awayRecord}. Who's your pick?
col (0.35 think): {homeThe}. Your own building, your own fans. You skate harder.
pbp (0.55): You did?
col (0.4 amused): I had to. My mother was in row three.

pbp (0.6 happy): Two teams, two points, and nobody's going home quietly! {away} against {home}!
col (0.4): I'll go with {awayThe}.
pbp (0.6 surprised): In this building? They'll throw things at you!
col (0.4 laughing): They already do!` },
      { id: 'star', if: [has('star.name'), has('star.said')], shot: ON('col'), gfx: [PROFILE('star', 'Watch him')], talk: `
col (0.45): This is the guy. {star.name}. He's got {star.said}.
pbp (0.6 happy): He can fly! How do you slow him down?
col (0.45): You stand in front of him.
pbp (0.5): That's all?
col (0.4 amused): You stand in front of him fast.

pbp (0.65 happy): Keep your eyes on {star.name} tonight! {star.said}!
col (0.4): He's got great hands. I'd make him use them to hold on to the boards.
pbp (0.55 laughing): There he is! There's the Rennie Gault I know!

col (0.4): If I'm coaching the other bench, I've got {star.name}'s name on the board. Underlined.
pbp (0.55): With {star.said}, I believe it!
col (0.4 amused): Twice. Underlined twice.` },
      { id: 'goalies', if: [has('awayGoalie.name'), has('homeGoalie.name')], shot: ON('pbp'), gfx: [PROFILE('homeGoalie', 'In net')], talk: `
pbp (0.55): In net, it's {homeGoalie.name} for {homeThe}. {awayGoalie.name}'s down the other end.
col (0.4): You want to beat him? Get in his way. He can't stop what he can't see.
pbp (0.5): And if he whacks you with his stick?
col (0.4 amused): He will! That's how you know you're in the right spot.

pbp (0.55): Your goalies tonight, {homeGoalie.name} for {homeThe} and {awayGoalie.name} for {awayThe}.
col (0.35): I don't understand goalies. I never have.
pbp (0.5): What don't you understand?
col (0.45 confused shrug): Somebody shoots a puck at your head, and you lean toward it!

pbp (0.55): {homeGoalie.name} gets the start for {homeThe}. Did you ever talk to your goalie before a game?
col (0.35): No, no. You leave the goalie alone.
pbp (0.45): What if he talks to you?
col (0.35 amused): You nod.` },
      { id: 'pick', shot: TWO, talk: `
pbp (0.65 happy): I want goals tonight! Give me ten goals!
col (0.45 amused): Give me two goals and a good fight.
pbp (0.6 laughing): I'll take both!

col (0.4): You getting nervous?
pbp (0.65 happy): I'm not nervous, I'm excited! My leg won't stop!
col (0.4): I can feel it. You're shaking the desk.

pbp (0.6): Give me a final score, Rennie. Right now, no thinking.
col (0.4): Three-two.
pbp (0.6): Who for?
col (0.45 laughing): You said no thinking!` },
      { id: 'go', shot: ON('pbp', 'push', 'close'), talk: `
pbp (0.85 happy): They're at center ice! {awayThe}, {homeThe}! Here we go!

pbp (0.8 happy point): Hang on to your drinks, everybody! It's time to drop the puck!

pbp (0.8 happy): Enough talking! Let's play some hockey!
col (0.5 happy): Finally!` },
    ],
  },
  break: {
    name: 'Cluster Puck: the booth, the period in review',
    beats: [
      { id: 'score', shot: { ...TWO, cut: 'sting' }, gfx: [SCORE], talk: `
if tied = true
pbp (0.8 happy): There's the horn! That's the {section}, and we're all square! {awayScore} apiece!
col (0.5 happy): Good! I don't want anybody comfortable!
pbp (0.65 laughing): I'm certainly not!

if margin = 1
pbp (0.75 happy): There goes the horn on the {section}! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.45): It's {leaderThe} by a nose. Lots of hockey left in that.
pbp (0.65 happy): And I'm here for all of it!

if margin = 2
pbp (0.75 happy): And that'll do it for the {section}! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.45): Two goals is nothing. I've seen two goals go in a minute.
pbp (0.6 happy): I'd pay to see that!

if margin >= 3
pbp (0.65): That's the end of the {section}, and {leaderThe} are running away with it! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.45 grimacing): I wouldn't want to be in that other room right now.
pbp (0.55): Is there yelling?
col (0.4): When it's bad, there's yelling. When it's this bad, nobody says a word.

if section = 3rd
pbp (0.9 happy spread): Sixty minutes, and nobody's won it! {awayScore} to {homeScore}! We're going to overtime!
col (0.6 happy): Yes! Free hockey!
pbp (0.8 laughing): My favourite kind!` },
      { id: 'goals', if: [over('periodGoalCount', 1)], shot: ON('col'), gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: '{venue}', at: 0.3, for: 6 }], talk: `
if periodGoalCount = 1
col (0.45): Just the one goal in the {section}. You want to see it again?
pbp (0.65 happy): I always want to see it again!

if periodGoalCount >= 2
col (0.5): {periodGoalsSaid} in that period. Let's go through them.
pbp (0.65 happy): Roll them! Roll them all!

if periodGoalCount >= 4
pbp (0.8 happy): {periodGoalsSaid}! In one period! Did anybody play defence?
col (0.5 annoyed): No! Nobody! Look at this!` },
      { id: 'goal', each: 'periodGoals', eachMax: 6, roll: '{reel}', shot: ON('pbp'), gfx: [REPLAY('{player}', '{team} · {period} {clock}')], talk: `
if strengthSaid missing
pbp (0.75 happy): Here's {player} for {teamThe}, with {clock} to go in the {period}! In it goes!
col (0.45): He had all day. Somebody's got to get a stick on him.

pbp (0.75 happy point): {player}! Watch this!
col (0.5): Nice shot. That's a nice shot.
pbp (0.65 happy): That makes it {scoreSaid}!

pbp (0.7 happy): Now {player}, for {teamThe}. {clock} left on the clock.
col (0.5 annoyed): Where's the defence? Who's got him? Nobody's got him!

if shot has
pbp (0.75 happy): {player}, with the {shot}! Look at that!
col (0.5 happy): The goalie never moved. He just looked behind him.

if assist has
pbp (0.7 happy): {assist} finds {player}, and it's in the net!
col (0.5): That's the pass. Forget the goal, look at the pass.

if strengthSaid = on the power play
pbp (0.75 happy): {player} on the power play! A man up, and they made it count!
col (0.45 annoyed): That's what a dumb penalty costs you. Right there.

if strengthSaid = short-handed
pbp (0.9 surprised): {player}! Short-handed! They were a man down!
col (0.6 laughing): You can't let that happen! You've got an extra guy!

if strengthSaid = into the empty net
pbp (0.65 happy): {player} into the empty net! {scoreSaid}!
col (0.45 amused): Even I could score that one.` },
      { id: 'none', if: [is('periodGoalCount', '0')], shot: ON('col'), gfx: [SHOTS], talk: `
col (0.45): No goals in the {section}, and it wasn't for lack of trying. {periodShots} shots.
pbp (0.6): The goalies were standing on their heads!
col (0.45): They earned their orange slices.

pbp (0.6): Nothing going in that period. What do you do?
col (0.5 annoyed slam): Get in front of the net! Get your backside in his face!
pbp (0.6 laughing): You heard the man!` },
      { id: 'shots', if: [over('periodGoalCount', 1), over('markCount', 4)], shot: ON('col'), gfx: [SHOTS], talk: `
col (0.45 leanin): Here's where the shots came from. The close ones are the ones that hurt.
pbp (0.6): {shotsAway} for {awayThe}, {shotsHome} for {homeThe}!
col (0.45): Never mind how many. How many from there? That's what I look at.

if periodShots >= 20
pbp (0.7 happy): {periodShots} shots in one period! Look at all of that!
col (0.5 laughing): Those poor goalies. Somebody bring them a chair!

if periodShots <= 8
col (0.5 annoyed): {periodShots} shots. In twenty minutes! You can't score if you don't shoot!
pbp (0.55): Too much passing?
col (0.5): Way too much passing! Shoot the thing!

pbp (0.6): There's the whole game on one sheet of ice. What do you see?
col (0.45): Somebody's getting to the net and somebody's not.
pbp (0.55): And the one who gets there wins?
col (0.4 amused): You'd be amazed how often.` },
      { id: 'hits', if: [over('periodHits', 4)], shot: ON('col'), gfx: [STAT('Big hits', '{periodHits}', 'in the {section}', '', '{periodHits}')], talk: `
col (0.65 happy): {periodHits} big hits! Oh, I loved that period!
pbp (0.6 laughing): You were banging on the glass!
col (0.55 laughing): I got carried away!

pbp (0.65 surprised): {periodHits} hits that period! I felt a couple of those up here!
col (0.55 happy): That's how you do it! Shoulder down, keep your feet moving!
pbp (0.55): Do you miss it?
col (0.4): My back doesn't. I do.` },
      { id: 'fights', each: 'periodFights', eachMax: 2, if: [has('winner'), has('loser')], shot: ON('col'), gfx: [{ kind: 'versus', title: 'The fight', left: '{winner}', leftScore: '', leftColour: '', right: '{loser}', rightScore: '', rightColour: '', rows: ['Result: Won | Lost'], side: 'right', at: 0.2, for: 0 }], talk: `
col (0.65 happy): And we had a fight! {winner} and {loser}!
pbp (0.65): Who've you got?
col (0.6 happy): {winner}! It wasn't even close!

pbp (0.7 happy): {winner} and {loser} dropped the gloves, and this whole building got up!
col (0.55): {loser} started it, and {winner} finished it.
pbp (0.55 laughing): You were on your feet!
col (0.45 smug): I was stretching.

col (0.55 grimacing): {loser} led with his face there. Never lead with your face.
pbp (0.6 laughing): {winner} says thank you very much!` },
      { id: 'box', if: [over('periodPenaltyCount', 2)], shot: ON('pbp'), gfx: [{ kind: 'table', title: 'In the box', list: 'periodPenalties', row: '{player}: {infraction}', limit: 5, side: 'right', at: 0.2, for: 0 }], talk: `
pbp (0.6): {periodPenaltiesSaid} in the {section}. Is the ref being too tough?
col (0.6 annoyed): Yes! Let them play!
pbp (0.55 amused): You'd say that if a man had an axe.
col (0.5): Depends how he's holding it.

pbp (0.55): Busy night for the penalty box. {periodPenaltiesSaid} that period.
col (0.45): I spent a lot of time in there. Nice bench. You get to sit down.
pbp (0.55 laughing): You must have had your own cushion!

col (0.55 annoyed): {periodPenaltiesSaid}! You can't win a game from in there!
pbp (0.5): Spoken like a man who tried.
col (0.5 laughing): I tried for years!` },
      // everybody who went off, by name, each with the hit that did it run on the monitor
      { id: 'hurt', if: [has('player')], each: 'periodInjuries', eachMax: 4, roll: '{reel}', shot: ON('pbp'), gfx: [REPLAY('{player}', '{team} · Injured')], talk: `
pbp (0.4): {player} went off hurt. Here's the hit.
col (0.35): You never like that. You play hard, but you don't want that.

pbp (0.4): We lost {player} for a while there. Watch this.
col (0.4): Oh. That's right on the button.
pbp (0.35): It got quiet in here, didn't it?
col (0.3): Yeah. It did.

col (0.35): This one's {player}. I don't like watching this one.
pbp (0.35): He was helped off. We hope he's all right.

pbp (0.4): Here's where {player} got hurt.
col (0.35): He never saw him coming. Keep your head up out there.` },
      { id: 'death', if: [over('deaths', 1)], shot: TWO, talk: `
pbp (0.1 sad): We lost a player out there tonight, folks.
col (0.05 sad): He'll be back out of the vat. It doesn't make it any easier to watch.
pbp (0.1 sad): No. It doesn't.` },
      { id: 'lead', if: [over('flowCount', 2)], shot: ON('pbp'), gfx: [FLOW], talk: `
if leadChanges >= 2
pbp (0.75 happy): {leadChanges} lead changes already! Back and forth, back and forth!
col (0.5 laughing): I've got a sore neck!

if wire = true
pbp (0.6): {leaderThe} got the lead and they've hung on to it. What does the other bench do?
col (0.5): Hit somebody. Anybody. Wake the place up.
pbp (0.55 laughing): That's your answer to everything!
col (0.45): And it works!

if tied = true
pbp (0.65 happy): Look at that! Right back where we started!
col (0.5): So whoever wants it more. Go and get it.
pbp (0.6): Next goal's a big one!
col (0.5): Next goal's huge.` },
      { id: 'next', if: [{ fact: 'section', op: '!=', value: '3rd' }], shot: TWO, talk: `
pbp (0.6): What do you want to see in the {nextOrd}?
col (0.55): Bodies! In front of the net, along the boards, everywhere! Bodies!
pbp (0.6 laughing): I should've known!

pbp (0.6): If you had one minute in that dressing room, what would you say?
col (0.5): Shoot the puck. Then sit down.
pbp (0.55): That's about four seconds.
col (0.45 amused): They stop listening after four seconds.

col (0.45): You getting something to eat?
pbp (0.6 happy): Nachos! You want nachos?
col (0.5): Extra peppers. And don't get any on the jacket.
pbp (0.6 amused): You do like it!
col (0.45 annoyed): I don't want to look at nachos on it, that's all.` },
      { id: 'go', shot: { ...TWO, move: 'pull' }, gfx: [SCORE], talk: `
if section != 3rd
pbp (0.7 happy): The ice machine's coming out! Over to the desk, and we're right back here for the {nextOrd}!

if section != 3rd
pbp (0.65 happy): Go stretch your legs! We'll send you to the desk, and we'll see you for the {nextOrd}!
col (0.45 happy): Bring me something back.

if section = 3rd
pbp (0.85 happy): Overtime's next! Next goal wins it! Over to the desk, and don't you go anywhere!
col (0.55 happy): I'm not moving!` },
    ],
  },
  cut: {
    name: 'Cluster Puck: a cut to the booth',
    beats: [
      { id: 'hat', if: [is('cut', 'hattrick')], shot: { cam: 'cam1', frame: 'two', on: ['pbp', 'col'], move: 'push', cut: 'cut' }, gfx: [PROFILE('cutMan', 'Hat trick')], talk: `
pbp (1 happy spread): Hat trick! Hat trick! {cutMan.name} has three, and here come the hats!
col (0.7 laughing): That guy threw his shoe!
pbp (0.9 laughing): It counts! It all counts!

pbp (1 happy): That's three for {cutMan.name}! Three! Get your hats on the ice!
col (0.65 happy clap): You've got to love that! You've got to!
pbp (0.85 laughing): I'd throw mine, but I haven't got one!
col (0.55 laughing): Throw the jacket!

pbp (0.95 surprised holdup): {cutMan.name} again! That's a hat trick!
col (0.7 annoyed slam): Would somebody cover him? He's got two already! Cover him!
pbp (0.85 laughing): Too late now, Rennie!` },
      { id: 'late', if: [is('cut', 'late')], shot: { cam: 'cam1', frame: 'two', on: ['pbp', 'col'], move: 'push', cut: 'cut' }, gfx: [NOW('3rd period')], talk: `
if cutTied = true
pbp (1 happy spread): We're tied! {cutMan.name} ties it in the third! Oh, what a hockey game!
col (0.7 happy): Listen to that! I can't hear a thing!
pbp (0.9 happy): What?
col (0.7 laughing): I said I can't hear a thing!

if cutTied = true
pbp (0.95 happy point): {cutMan.name}! It's {awayScore} apiece! We have a brand new game!
col (0.65 happy): I've got goosebumps. Look at that. Look at my arm!

if cutTied = false
pbp (1 happy spread): {cutMan.teamThe} have the lead! {cutMan.name}, in the third! Oh, my!
col (0.7 happy): What a time to score! What a time!
pbp (0.85 laughing): You just punched me in the arm!
col (0.6 laughing): I'll do it again!

if cutTied = false
pbp (0.95 happy): {cutMan.name} puts them in front! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.65): Now hang on to it! Don't sit back! Everybody sits back!` },
      { id: 'late2', if: [is('cut', 'late')], shot: ON('col'), gfx: [PROFILE('cutMan', 'The big goal')], talk: `
pbp (0.7): What do you tell that bench now, Rennie?
col (0.55): Short shifts, and stay out of the box. Please, stay out of the box.
pbp (0.6 laughing): You've never stayed out of the box in your life!

col (0.55): You see how he got open? He just waited. Everybody else was in a panic, and he waited.
pbp (0.65 happy): Ice in his veins!
col (0.45 amused): And he's standing on more of it.` },
      { id: 'fight', if: [is('cut', 'fight'), has('cutLoser.name')], shot: { cam: 'cam1', frame: 'two', on: ['pbp', 'col'], move: 'push', cut: 'cut' }, gfx: [{ kind: 'versus', title: 'The fight', left: '{cutMan.name}', leftScore: '', leftColour: '{cutMan.colour}', right: '{cutLoser.name}', rightScore: '', rightColour: '{cutLoser.colour}', rows: ['Result: Won | Lost'], side: 'right', at: 0.2, for: 0 }], talk: `
col (0.85 happy flex): Did you see that? Did you see that right hand?
pbp (0.8 laughing): Sit down, Rennie!
col (0.7 happy): {cutMan.name}! What a beauty!

pbp (0.9 surprised): {cutMan.name} and {cutLoser.name}! They went at it!
col (0.75 happy): That's how it's done! No hugging! Just throw!
pbp (0.7 laughing): You're enjoying this way too much!

pbp (0.85 happy): And {cutMan.name} wins that one! {cutLoser.name} doesn't know what day it is!
col (0.65 laughing): I know that look! I've had that look!` },
      { id: 'death', if: [is('cut', 'death')], shot: { ...TWO, move: 'push' }, talk: `
pbp (0.1 sad): Oh no. {cutMan.name}'s down, and he's not moving.
col (0.05 sad): They're waving for the stretcher. That's it. He's gone.
pbp (0.05 sad): He'll be back from the vat. We'll give everybody a minute.

pbp (0.05 sad): Folks, we've lost {cutMan.name}.
col (0.05 sad): I've seen it before. It doesn't get easier.
pbp (0.05 sad): No, it doesn't.` },
      { id: 'back', if: [{ fact: 'cut', op: '!=', value: 'death' }], shot: ON('pbp', 'push', 'close'), talk: `
pbp (0.8 happy): Back to the ice! We're not done!

pbp (0.75 happy): Here we go again! Back down there!

pbp (0.75): Back to the game before Rennie climbs over the rail!
col (0.6 laughing): Don't tempt me!` },
      { id: 'back2', if: [is('cut', 'death')], shot: ON('pbp', 'push'), talk: `
pbp (0.1): They're getting ready to go again. Let's go back down.` },
    ],
  },
  end: {
    name: 'Cluster Puck: the booth, the game in review',
    beats: [
      { id: 'final', shot: { ...TWO, cut: 'sting' }, gfx: [SCORE], talk: `
if margin = 1
if endedIn = regulation
pbp (0.9 happy spread): It's over! {winnerThe} win it by one! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.6 happy): Whew! I've sweated right through this shirt!
pbp (0.7 laughing): You didn't even play!

if endedIn = overtime
pbp (0.95 happy spread): {winnerThe} win it in overtime! What a game! What a game!
col (0.65 happy): One shot, and everybody goes home! I love it!
pbp (0.75 laughing): I've got no voice left!
col (0.5 amused): I can still hear you.

if endedIn = a shootout
pbp (0.9 happy): It took a shootout, but {winnerThe} have it! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.5 annoyed): I hate a shootout.
pbp (0.65 laughing): You were standing on your chair!
col (0.5 amused): I hate it standing up.

if margin >= 4
pbp (0.7 happy): That's the horn, and {winnerThe} win it going away! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.45): Nobody's going to want to watch that one again. Well, half of them will.

if margin >= 2
if margin <= 3
pbp (0.8 happy): There's the final horn! {winnerThe} beat {loserThe}! {awayNick} {awayScore}, {homeNick} {homeScore}!
col (0.5 happy): Good one! Good hard hockey game!
pbp (0.65 happy): Didn't I tell you? I told you it'd be good!` },
      { id: 'death', if: [over('deaths', 1)], shot: TWO, talk: `
pbp (0.1 sad): We want to stop for a second. We lost a player on the ice tonight.
col (0.05 sad): He'll wake up in the vat tomorrow. Tonight's hard on his family, though.
pbp (0.1 sad): Our best to all of them.` },
      { id: 'decider', if: [has('decider.name')], shot: ON('col', 'push'), gfx: [PROFILE('decider', 'The winner')], talk: `
if endedIn = overtime
col (0.6 happy): It was {decider.name}. Overtime, one chance, and he buried it.
pbp (0.8 happy): And they all jumped on him! He's still under there!

if endedIn = regulation
pbp (0.65): So which one won it, Rennie?
col (0.5): {decider.name}, in {decider.periodSaid}. That's the one they couldn't get back.
pbp (0.65 happy): What a time to get it!

if endedIn = regulation
if decider.strength = pp
col (0.55 annoyed): You know what lost it? A penalty. {decider.name} scored the winner on the power play.
pbp (0.6): So stay out of the box?
col (0.5): Stay out of the box! I say it every night!

if endedIn = regulation
if margin <= 2
col (0.5): For me it's {decider.name}. He got the winner in {decider.periodSaid}, and then they hung on.
pbp (0.65 happy): Hung on by their fingernails!` },
      { id: 'so', if: [is('endedIn', 'a shootout'), has('soWinner.name')], shot: ON('pbp', 'push'), gfx: [PROFILE('soWinner', 'Won the shootout')], talk: `
pbp (0.75 happy): {soWinner.name} had it on his stick, with everybody watching, and he scored!
col (0.55): I couldn't do that. All that ice, all by yourself. No thank you.

col (0.5): Give {soWinner.name} credit. Your hands go cold out there.
pbp (0.65 happy): His didn't!` },
      { id: 'goals', if: [over('goalCount', 1)], shot: ON('col'), gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: '{venue}', at: 0.3, for: 6 }], talk: `
if goalCount >= 2
col (0.45): {goalsSaid} tonight. Shall we?
pbp (0.7 happy): We shall! Roll the goals!

if goalCount >= 8
pbp (0.8 happy): {goalsSaid}! That's what I'm talking about! Let's see them again!
col (0.5 annoyed): I can't look. The defence was terrible.

if goalCount = 1
pbp (0.65): One goal in the whole game, and it was enough. Here it is!` },
      { id: 'goal', each: 'goals', eachMax: 8, roll: '{reel}', shot: ON('pbp'), gfx: [REPLAY('{player}', '{team} · {period} {clock}')], talk: `
pbp (0.7 happy): {player} for {teamThe}, in the {period}! That made it {scoreSaid}!

pbp (0.7 happy): Here's {player}! Beautiful!
col (0.5 happy): He picked his spot there.

pbp (0.7 happy): {player}, with {clock} left in the {period}! {scoreSaid}!

pbp (0.7 happy): Then it was {player}, for {teamThe}!
col (0.5 annoyed): Look at the gap! You could park a truck in that gap!

if assist has
pbp (0.7 happy): {assist} to {player}, and in!
col (0.5): Two passes and it's in the net. That's how you draw it up.

if shot has
pbp (0.7 happy): {player}! The {shot}, and it's {scoreSaid}!

if strengthSaid = on the power play
pbp (0.7 happy): {player}, with the extra man! Power play goal!

if strengthSaid = short-handed
pbp (0.85 surprised): And {player}, short-handed! I still don't believe that one!

if strengthSaid = into the empty net
pbp (0.65 happy): And {player} puts it in the empty net. Good night!
col (0.45 amused): Drive home safe.` },
      { id: 'story', if: [over('flowCount', 2)], shot: ON('pbp'), gfx: [FLOW], talk: `
if comebackSaid has
pbp (0.8 happy): Look at that! {winnerThe} were {comebackSaid}, and they won it!
col (0.55 happy): You can't teach that. You can't! They just wouldn't lie down!

if leadChanges >= 2
pbp (0.7 happy): {leadChanges} lead changes tonight! I'm worn out!
col (0.45 amused): You talked the whole time. That's why.

if wire = true
pbp (0.6): {winnerThe} scored first, and they never gave it up.
col (0.5): Get one, get another one, and sit on their heads. Good hockey.` },
      { id: 'shots', if: [over('markCount', 6)], shot: ON('col'), gfx: [SHOTS], talk: `
col (0.45 leanin): There's every shot on net. {shotsAway} for {awayThe}, {shotsHome} for {homeThe}.
pbp (0.55): Did the right team win?
col (0.45): I'm not saying. I've got to walk past both dressing rooms.

if shutout = true
pbp (0.75 happy): And {loserThe} couldn't get one past him! That's a shutout!
col (0.55 happy): Buy that goalie a steak!

if shots >= 60
pbp (0.75 happy): Look at all that rubber! {shots} shots tonight!
col (0.5): Those goalies are going to be seeing pucks when they close their eyes.

pbp (0.6): If you're a goalie, do you look at this?
col (0.45): Never. You find the guy who screened you, and you glare at him.` },
      { id: 'stars', if: [has('stars.1.name')], shot: ON('col'), gfx: [{ kind: 'stars', title: 'Three stars', list: 'stars', row: '{tonight}', limit: 3, side: 'right', at: 0.2, for: 0 }], talk: `
col (0.5): Three stars. First star's {stars.0.name}. Easy.
pbp (0.65 happy): No argument from me! What a night he had!
col (0.45 amused): Wait, no argument? Are you feeling all right?

pbp (0.65 happy): Give me your three stars, Rennie!
col (0.5): {stars.0.name}, then {stars.1.name}. And I want one for the guy who drives the ice machine.
pbp (0.6 laughing): You can't give him one!
col (0.5): Did you see those corners?

if hatTrick.name has
pbp (0.8 happy): {hatTrick.name} had a hat trick! He's got to be up there!
col (0.55 happy): He's up there. They're still picking up the hats.` },
      { id: 'rough', if: [over('fightCount', 1)], shot: ON('col'), gfx: [STAT('Dropped the gloves', '{fightCount}', 'times tonight', '', '{fightCount}')], talk: `
if fightCount = 1
col (0.6 happy): We got a fight, too. I'd have been upset if we didn't get a fight.
pbp (0.6 laughing): You'd have started one!

if fightCount >= 2
col (0.7 happy): And {fightsSaid}! Beautiful!
pbp (0.6 laughing): Your mother's watching, Rennie!
col (0.55 laughing): She taught me the left!` },
      { id: 'bye', shot: { ...TWO, move: 'pull' }, gfx: [{ kind: 'lower', text: '{pbp.name} and {col.name}', sub: 'Good night from {venue}', at: 0.3, for: 0 }], talk: `
pbp (0.7 happy): For {col.name}, I'm {pbp.name}! Thanks for watching, and good night from {venue}! Over to the desk!
col (0.45 happy): Night, everybody.

pbp (0.65 happy): That's all from us, folks! Rennie, you coming for a beer?
col (0.5 amused): Are you wearing that?
pbp (0.7 laughing): Good night, everybody! Here's the desk!

col (0.4): Go home and put some ice on it. Whatever it is.
pbp (0.65 laughing): Good advice! From {venue}, good night! Over to you at the desk!` },
    ],
  },
};
