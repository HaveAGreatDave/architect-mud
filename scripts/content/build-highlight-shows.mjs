// Writes KSAB5's two highlight shows, Dead Reckoning (Deadball) and The Sin Bin (Cluster Puck),
// as media_graphics rows of kind 'magazine'. Edit the lines here and run:
//   node scripts/content/build-highlight-shows.mjs
// then `npm run content:import`. The show builder is plugins/broadcast/sports/highlight-show.js.
//
// A pool is a list of threads. A thread is a plain string (the host says it) or a list of turns,
// [role, text], role 'h' the host, 'c' the co-host, 'g' the guest. Tokens are in braces.
import { writeFileSync } from 'node:fs';

const T = (...turns) => turns;

const DEADBALL = {
  kind: 'magazine', format: 1, id: 'mag_dead_reckoning', name: 'Dead Reckoning', sport: 'baseball',
  broadcast: 'bc_1783289744953', colour: '#d8a040', accent: '#f4ead2',
  tagline: 'Every run. Every body. Every grudge.',
  hosts: { host: '{announcer}', cohost: '{analyst}' },
  guests: [{ name: 'Joan Dempsey', role: 'KSAB5 Sports' }, { name: 'Lou Ferraro', role: 'KSAB5 Sports' }],
  formers: [
    { name: 'Augie Fenwright', role: 'Former slugger, 212 home runs' },
    { name: 'Ruthie Stalworth', role: 'Former catcher, nine seasons' },
    { name: 'Moose Gallimore', role: 'Former pitcher, two Curtain Calls' },
  ],
  pools: {
    open: [
      T(['h', "Good evening, and welcome to Dead Reckoning. I'm {host}."], ['c', "I'm {cohost}. We've got {games} games to get through and most of them were ugly."]),
      T(['h', "This is Dead Reckoning. {host} here, {cohost} beside me, and the scores are in."], ['c', "Some of them are in. A few are still being hosed off the infield."]),
      T(['h', "Welcome to Dead Reckoning, where we add up the day. I'm {host}."], ['c', "And I'm {cohost}. Let's do the arithmetic."]),
      T(['h', "Dead Reckoning. The day in Deadball, the table, and who's next."], ['c', "Grab a drink. It's a long one tonight."]),
    ],
    'results.intro': [
      T(['h', "{games} games today. Let's start at the top."]),
      T(['h', "We'll go through all {games} of today's games in order."], ['c', "Some deserve it more than others."]),
      T(['h', "Here's how today went."]),
    ],
    'results.yesterday': [
      T(['h', "Nothing's finished today yet, so here's yesterday again, all {games} games."], ['c', "Worth seeing twice. Most of it."]),
      T(['h', "No finals today so far. We'll go back over yesterday."]),
    ],
    'results.none': [
      T(['h', "No games to show you yet. It's early in the month."], ['c', "Which means everybody's still unbeaten in their own head."]),
    ],
    final: [
      T(['h', "At {venue}, {winner} beat {loser}, {score}."], ['c', "Solid. Not pretty, but solid."]),
      T(['h', "{winner} over {loser}, {score}."], ['c', "{loser} had chances. They just didn't take them."]),
      T(['h', "Final from {venue}: {winner} {w}, {loser} {l}."], ['c', "{winner} did the simple things well. That's usually enough."]),
      T(['h', "{winner} take it from {loser}, {score}."], ['c', "Good pitching, a couple of timely hits. Nothing fancy."]),
    ],
    'final.close': [
      T(['h', "A one-run game at {venue}. {winner} hang on against {loser}, {score}."], ['c', "Nobody in the stands sat down for the last three innings."]),
      T(['h', "{winner} by a run, {score}, over {loser}."], ['c', "{loser} will be thinking about that one all night."]),
      T(['h', "Close one. {winner} {w}, {loser} {l}."], ['c', "That's the kind of game you lose sleep over. If you're {loser}."]),
    ],
    'final.blowout': [
      T(['h', "{winner} beat {loser} {score}."], ['c', "That wasn't a ballgame. That was an incident report."]),
      T(['h', "{winner} {w}, {loser} {l}. A {margin}-run win."], ['c', "{loser} should check the vat queue. Some of them may want a new body after that."]),
      T(['h', "{winner} ran {loser} out of {venue}, {score}."], ['c', "By the seventh the {loser} dugout was just people looking at their shoes."]),
    ],
    replay: [
      T(['h', "Here's the play. {player}, {when}."], ['c', "Watch it again. That's the game right there."]),
    ],
    'replay.grandslam': [
      T(['h', "Bases loaded, {when}, and {player} empties them."], ['c', "Grand slam. Four runs on one swing. You don't come back from that."]),
      T(['h', "Here it is. {player}, {when}, bases full."], ['c', "Look where that ball lands. Somebody's still looking for it."]),
      T(['h', "{player} with a grand slam for {team}."], ['c', "The pitcher knew the moment it left the bat. Look at his face."]),
    ],
    'replay.late': [
      T(['h', "{when}, and {player} gets {team} even."], ['c', "Late and tied. That's when you find out who wants it."]),
      T(['h', "Here's {player} in the {when} for {team}."], ['c', "Clutch. That's the only word for it."]),
    ],
    'replay.decider': [
      T(['h', "This is the one that won it. {player}, {when}."], ['c', "{team} were never behind after that."]),
      T(['h', "The go-ahead play. {player} for {team}, {when}."], ['c', "Simple play, right time. That's baseball."]),
      T(['h', "{when}, {player} puts {team} ahead for good."], ['c', "The rest of the game was just {other} running out of outs."]),
    ],
    'replay.walkoff': [
      T(['h', "Last of the ninth. {player}."], ['c', "Walk-off. Look at the dugout empty. Somebody's getting hurt in that pile."]),
      T(['h', "Walk-off for {team}. {player} sends them home."], ['c', "That's why you stay till the end."]),
    ],
    'table.close': [
      T(['h', "Here's the table. {leader} on top at {leaderRecord}."], ['c', "{second} are {gap} {unit} back. That's nothing."]),
      T(['h', "{leader} lead, {second} right behind them."], ['c', "{gap} {unit}. One bad weekend and it flips."]),
    ],
    table: [
      T(['h', "Here's the table. {leader} on top at {leaderRecord}."], ['c', "{second} are {gap} {unit} back. They need help."]),
      T(['h', "The standings. {leader} lead the league, {second} next."], ['c', "And {last} at the bottom, {lastRecord}. Somebody's got to be."]),
      T(['h', "{leader} are top, {leaderRecord}."], ['c', "Look at the form column. That tells you more than the record does."]),
    ],
    leaders: [
      T(['h', "The leaders. {player} leads the league with {stat}."], ['c', "{second} is right behind with {secondStat}. Keep an eye on that."]),
      T(['h', "{player} is having a month. {stat}."], ['c', "Pitchers have started walking him on purpose. That tells you everything."]),
      T(['h', "Top of the batting chart, {player}, {stat}."], ['c', "Nobody's figured out how to pitch to him yet."]),
    ],
    'story.intro': [
      T(['h', "Let's talk about the stories this month."]),
      T(['h', "A few things worth watching."], ['c', "More than a few."]),
      T(['c', "Can I talk about what's going on in this league?"], ['h', "Go on."]),
    ],
    'story.hot': [
      T(['h', "{club} have won {n} straight."], ['c', "And they're not lucky wins. They're beating people properly."]),
      T(['c', "{club}. {n} in a row."], ['h', "They're {place} now. Where do they end up?"], ['c', "Higher than that, if this keeps going."]),
      T(['h', "{n} straight for {club}."], ['c', "When a club gets hot like this, everybody hits. Even the pitchers."]),
    ],
    'story.cold': [
      T(['h', "{club} have lost {n} in a row."], ['c', "Somebody in that clubhouse needs to say something. Loudly."]),
      T(['c', "{club}, {n} straight losses."], ['h', "What's wrong with them?"], ['c', "Everything. Pick something."]),
      T(['h', "{n} straight losses for {club}. They're {record} now."], ['c', "The fans have stopped booing. That's worse."]),
    ],
    'story.surge': [
      T(['h', "{club} have won {w5} of their last five."], ['c', "Their record still says {record}, but that's not the club we're watching now."]),
      T(['c', "Watch {club}. {w5} of the last five."], ['h', "From where they started, that's a real turn."]),
    ],
    'story.slide': [
      T(['h', "{club} have won just {w5} of their last five."], ['c', "They were a good club two weeks ago. Something broke."]),
      T(['c', "I'm worried about {club}."], ['h', "{w5} of their last five."], ['c', "And they don't look like they know why."]),
    ],
    'story.race': [
      T(['h', "The race at the top. {club} and {other}, {gap} {unit} apart."], ['c', "This goes down to the last week. I'd bet on it."]),
      T(['c', "{club} and {other}. Nobody's pulling away."], ['h', "{club} at {record}, {other} at {otherRecord}."], ['c', "Every game between now and the end matters."]),
    ],
    'story.runaway': [
      T(['h', "{club} are {gap} {unit} clear at the top."], ['c', "At this point it's theirs to lose."]),
      T(['c', "Can anybody catch {club}?"], ['h', "{gap} {unit} back is {other}."], ['c', "I don't think so. Not this month."]),
    ],
    'story.basement': [
      T(['h', "At the bottom, {club}, {record}."], ['c', "{wins} wins. They'll want this month over."]),
      T(['c', "{club} have won {wins} games."], ['h', "Any reason for hope?"], ['c', "The month ends eventually."]),
    ],
    'story.rivalry': [
      T(['h', "{club} and {other} have met {met} times this month."], ['c', "{aw} wins to {bw}. And they don't like each other."]),
      T(['c', "{club} against {other} is the series to watch."], ['h', "{met} meetings, {close} of them decided by a run."], ['c', "These two bring out the worst in each other. I love it."]),
    ],
    'story.upset': [
      T(['h', "{club} beat {other}, {score}. Nobody saw that coming."], ['c', "{other} looked past them. They won't do it again."]),
      T(['c', "Big upset. {club} over {other}."], ['h', "{score}."], ['c', "That's what makes this league worth watching."]),
    ],
    'guest.reporter': [
      T(['h', "{guest} joins us. What are you hearing?"], ['g', "People around {club} are nervous. They know the next week decides their month."], ['c', "Good. They should be."]),
      T(['h', "{guest} is with us from the press box."], ['g', "I spoke to a few players today. They're tired, they're sore, and some of them came out of the vat this week."], ['c', "That's Deadball."]),
    ],
    'guest.reporter.hot': [
      T(['h', "{guest}, you were with {club} today."], ['g', "Their clubhouse is loud. Music on, everybody talking. Winning {n} straight does that."], ['c', "Enjoy it while it lasts."]),
    ],
    'guest.reporter.cold': [
      T(['h', "{guest}, how's the mood around {club}?"], ['g', "Quiet. The manager wouldn't talk to us after the game. Nobody would."], ['c', "{n} straight losses. I wouldn't talk either."]),
    ],
    'guest.reporter.race': [
      T(['h', "{guest}, the race between {club} and {other}."], ['g', "Both clubhouses are watching the other's scores. They say they aren't. They are."], ['c', "Of course they are."]),
    ],
    'guest.former': [
      T(['h', "In the studio tonight, {guest}. Welcome."], ['g', "Good to be here. Better than playing, these days."], ['c', "What do you make of {club}?"], ['g', "They're good. Back in my day we'd have found a way to beat them anyway."]),
      T(['h', "We're joined by {guest}."], ['g', "Thanks. My knees say hello too."], ['c', "Is this league harder than when you played?"], ['g', "Faster. Meaner. More blood. I'd still have hit off them."]),
    ],
    'guest.former.hot': [
      T(['h', "{guest} is here. You've been on a run like {club}'s."], ['g', "{n} straight is a good feeling. You stop thinking. That's the trick, don't think."], ['c', "It's always the thinking that ruins it."]),
    ],
    'guest.former.cold': [
      T(['h', "{guest}, what would you tell {club} right now?"], ['g', "Stop reading about yourselves. Play one inning at a time."], ['c', "{n} straight losses. They need more than that."], ['g', "Then they need a new pitcher."]),
    ],
    'guest.player': [
      T(['h', "On the line from the clubhouse, {player} of {team}."], ['g', "Thanks for having me."], ['c', "Walk us through the {when}."], ['g', "I was looking for something I could hit. He gave it to me."]),
      T(['h', "We've got {player} on the line."], ['g', "Hi. I'm still in my uniform."], ['c', "Big day for you."], ['g', "Good day for the club. That's what counts."]),
    ],
    'ahead.intro': [
      T(['h', "Here's what's coming up."]),
      T(['h', "Next on the slate, {games} games."], ['c', "Some good ones."]),
    ],
    ahead: [
      T(['h', "{when}, {away} at {home}."]),
    ],
    'ahead.first': [
      T(['h', "{when}, {away} at {home}. First meeting this month."], ['c', "{away} at {awayRecord}, {home} at {homeRecord}."]),
    ],
    'ahead.rematch': [
      T(['h', "{when}, {away} at {home}. They've met {met} times, {aw} wins to {hw}."]),
      T(['h', "{when}, it's {away} at {home} again."], ['c', "The series is {aw} to {hw}. Lot to settle."]),
    ],
    'ahead.final': [
      T(['h', "{when}, the final. {away} against {home}."], ['c', "The whole month, one game. Don't miss it."]),
    ],
    'ahead.pick': [
      T(['c', "I'll take {pick} in that one."]),
      T(['c', "{pick}. Don't ask me why."], ['h', "Why?"], ['c', "I said don't ask."]),
      T(['c', "Toss-up. If I had to pick, {pick}."]),
    ],
    'ahead.story.hot': [
      T(['c', "Watch {club} in that one. {n} straight and counting."]),
    ],
    'ahead.story.cold': [
      T(['c', "{club} need that one badly. {n} straight losses."]),
    ],
    'ahead.story.rivalry': [
      T(['c', "{club} and {other}. Bring a helmet if you're going."]),
    ],
    'ahead.story.race': [
      T(['c', "With the race this close, every game counts. {club} can't drop this."]),
    ],
    close: [
      T(['h', "That's Dead Reckoning. I'm {host}."], ['c', "I'm {cohost}. See you at the park."]),
      T(['h', "That's the day. Thanks for watching Dead Reckoning."], ['c', "Stay alive till the next one."]),
    ],
    // the booth before a game: one storyline about the two clubs, said by the colour man
    'booth.leader': [
      T(['c', "Watch {player} tonight. {stat}, {rank} in the league."]),
      T(['h', "{player} is in the line-up."], ['c', "{stat}. Pitch around him if you've got any sense."]),
    ],
    'booth.around': [
      T(['h', "While we stretch, around the league. {games} other games today."]),
      T(['h', "Seventh-inning stretch. Let's see how everybody else did today."]),
    ],
    'booth.score': [
      T(['h', "{winner} beat {loser}, {score}."]),
      T(['h', "{winner} over {loser}, {score}."], ['c', "Good win."]),
      T(['h', "{loser} lost to {winner}, {score}."]),
    ],
    'booth.elsewhere': [
      T(['c', "Something else worth knowing about."]),
      T(['h', "Elsewhere in the league."]),
    ],
    'booth.next': [
      T(['h', "Next up, {when}, {away} at {home}."], ['c', "Series is {aw} to {hw}."]),
      T(['h', "{when}, {away} visit {home}. Right here on KSAB5."]),
    ],
    'booth.next.first': [
      T(['h', "Next up, {when}, {away} at {home}."], ['c', "First time they've met this month."]),
      T(['h', "{when}, {away} visit {home} for the first time this month."]),
    ],
    'booth.end.series.level': [
      T(['c', "That squares the season series with {other}, {n} apiece."]),
    ],
    'booth.end.extend': [
      T(['c', "That's {n} straight for {club}."]),
      T(['c', "{club} keep rolling. {n} in a row now."]),
    ],
    'booth.end.snapWin': [
      T(['c', "And {club} finally win one. That's {n} straight losses over."]),
      T(['c', "{club} needed that. The losing streak ends at {n}."]),
    ],
    'booth.end.snapLoss': [
      T(['c', "{other} snap {club}'s run at {n}."]),
    ],
    'booth.end.series': [
      T(['h', "{club} lead the season series with {other}, {aw} to {bw}."]),
      T(['c', "That makes it {aw} to {bw} between these two this month."]),
    ],
    'booth.end.race': [
      T(['c', "Big result at the top of the table. {club} gain ground on {other}."]),
    ],
    'booth.end.plug': [
      T(['h', "Every run from today is on {show}, right here between games."]),
      T(['h', "Full highlights on {show}, coming up on KSAB5."]),
    ],
    'booth.hot': ["{club} come in having won {n} straight."],
    'booth.cold': ["{club} have lost {n} in a row. They need this."],
    'booth.surge': ["{club} have won {w5} of their last five. They're a different club lately."],
    'booth.slide': ["{club} have won just {w5} of their last five. Something's off with them."],
    'booth.race': ["{club} and {other} are {gap} {unit} apart at the top. Every game counts now."],
    'booth.runaway': ["{club} are {gap} {unit} clear. Everybody else is playing for second."],
    'booth.basement': ["{club} have {wins} wins this month. They're playing for pride now."],
    'booth.rivalry': ["{club} and {other} have met {met} times this month, {aw} wins to {bw}. They don't like each other."],
    'booth.upset': ["Remember {club} beat {other} {score} not long ago. Nobody expected that."],
  },
};

const PUCK = {
  kind: 'magazine', format: 1, id: 'mag_sin_bin', name: 'The Sin Bin', sport: 'hockey',
  broadcast: 'bc_cluster_puck', colour: '#40c8ff', accent: '#e8f6ff',
  tagline: 'Goals, fights, and the body count.',
  hosts: { host: '{announcer}', cohost: '{analyst}' },
  guests: [{ name: 'Lou Ferraro', role: 'KSAB5 Sports' }, { name: 'Joan Dempsey', role: 'KSAB5 Sports' }],
  formers: [
    { name: 'Bones McTavish', role: 'Former enforcer, 400 penalty minutes' },
    { name: 'Ingrid Vasko', role: 'Former goaltender, three Cups' },
    { name: 'Lefty Doucette', role: 'Former winger, died twice on the ice' },
  ],
  pools: {
    open: [
      T(['h', "You're in The Sin Bin. I'm {host}."], ['c', "I'm {cohost}. {games} games today, and the medics earned their pay."]),
      T(['h', "Welcome to The Sin Bin, the day in Cluster Puck."], ['c', "Goals, fights, and a couple of people who'll be back out of the vat by Thursday."]),
      T(['h', "This is The Sin Bin. {host} and {cohost} with you."], ['c', "Sit down. There's a lot of tape to get through."]),
      T(['h', "Good evening and welcome to The Sin Bin."], ['c', "Somebody lost teeth today. Let's find out who."]),
    ],
    'results.intro': [
      T(['h', "{games} games today. Here they are."]),
      T(['h', "Let's go through today's {games} games."], ['c', "In order of violence, I hope."], ['h', "In order of time."]),
      T(['h', "Here's how the day went on the ice."]),
    ],
    'results.yesterday': [
      T(['h', "No finals yet today, so let's go back over yesterday's {games} games."], ['c', "Some of it's worth a second look."]),
    ],
    'results.none': [
      T(['h', "No games finished yet. The season's young."], ['c', "Everybody's got all their teeth. Give it a week."]),
    ],
    final: [
      T(['h', "{winner} beat {loser}, {score}, at {venue}."], ['c', "{winner} won the battles along the boards. That was the game."]),
      T(['h', "{winner} over {loser}, {score}."], ['c', "{loser} had the puck plenty. Didn't do much with it."]),
      T(['h', "Final: {winner} {w}, {loser} {l}."], ['c', "Good goaltending decided this one."]),
    ],
    'final.close': [
      T(['h', "{winner} by one, {score}, over {loser}."], ['c', "{loser} pulled the goalie and nearly got it back. Nearly."]),
      T(['h', "One-goal game. {winner} {w}, {loser} {l}."], ['c', "Tight, nasty, great hockey."]),
    ],
    'final.blowout': [
      T(['h', "{winner} beat {loser} {score}."], ['c', "{loser}'s goalie is going to need a new body or a new career."]),
      T(['h', "{winner} {w}, {loser} {l}. A {margin}-goal win."], ['c', "By the third period {loser} were just trying to get out alive."]),
    ],
    replay: [
      T(['h', "Here it is. {player}, {when}."], ['c', "Look at that. Run it back."]),
      T(['h', "{player} for {team} in the {when}."], ['c', "Watch the goalie. He never saw it."]),
    ],
    'replay.hattrick': [
      T(['h', "{player}'s third of the night, in the {when}."], ['c', "Hat trick. The hats are coming down. Some of them are still on heads."]),
      T(['h', "There's the hat trick for {player}."], ['c', "Three goals. The goalie's going to see that one in his sleep."]),
    ],
    'replay.late': [
      T(['h', "In the {when}, {player} for {team}."], ['c', "Late goal. That's the one that hurts."]),
      T(['h', "{player}, {when}, with time running out."], ['c', "Look at the shot. Top corner. No chance."]),
    ],
    'replay.fight': [
      T(['h', "And here's the fight. {player} and {loserName}."], ['c', "{player} wins it clearly. Look at the left hand."]),
      T(['h', "{when}, the gloves come off. {player} against {loserName}."], ['c', "{loserName} went down and stayed down. That's a decision."]),
    ],
    'replay.death': [
      T(['h', "We have to show this one. {player} of {team}, {when}."], ['c', "He was dead before he hit the ice. He'll be back out of the vat, but still."]),
      T(['h', "The hit that killed {player}, {when}."], ['c', "Nobody was penalised. That's Cluster Puck."]),
    ],
    'replay.decider': [
      T(['h', "The winner. {player} for {team}, {when}."], ['c', "{team} never trailed after that."]),
      T(['h', "Here's what won it. {player}, {when}."], ['c', "Clean shot, good screen. Textbook."]),
    ],
    'replay.ot': [
      T(['h', "Overtime, and {player} ends it."], ['c', "Look at the bench come over the boards."]),
    ],
    'table.close': [
      T(['h', "The table. {leader} lead with {leaderRecord}."], ['c', "{second} are {gap} {unit} back. Close."]),
      T(['h', "{leader} on top, {second} right there."], ['c', "{gap} {unit} in it. Every game's a big one now."]),
    ],
    table: [
      T(['h', "The table. {leader} lead with {leaderRecord}."], ['c', "{second} are {gap} {unit} back. That's a lot of hockey to make up."]),
      T(['h', "Here's the CPhL standings. {leader} on top."], ['c', "{last} at the bottom, {lastRecord}. Rough month."]),
      T(['h', "{leader} top the league."], ['c', "Look at the last-five column. That's who's really playing well."]),
    ],
    leaders: [
      T(['h', "Scoring leaders. {player}, {stat}."], ['c', "{second} is close behind, {secondStat}."]),
      T(['h', "{player} leads the league. {stat}."], ['c', "Every team knows he's coming and nobody can stop him."]),
    ],
    'story.intro': [
      T(['h', "The stories of the season so far."]),
      T(['c', "Let me talk about a couple of clubs."], ['h', "Go ahead."]),
      T(['h', "What are we watching this month?"], ['c', "Plenty."]),
    ],
    'story.hot': [
      T(['h', "{club} have won {n} straight."], ['c', "Everything's going in for them. Every bounce."]),
      T(['c', "{club}, {n} in a row."], ['h', "They're {place}."], ['c', "Not for long. They're going up."]),
    ],
    'story.cold': [
      T(['h', "{club} have lost {n} straight."], ['c', "The goalie's playing well. Everybody in front of him isn't."]),
      T(['c', "{club}. {n} losses in a row."], ['h', "What do they do?"], ['c', "Start a fight. Change the mood."]),
    ],
    'story.surge': [
      T(['h', "{club} have taken {w5} of their last five."], ['c', "They started slow. They're not slow now."]),
    ],
    'story.slide': [
      T(['h', "{club} have won {w5} of their last five."], ['c', "Something's wrong in that room."]),
    ],
    'story.race': [
      T(['h', "At the top, {club} and {other}, {gap} {unit} apart."], ['c', "This goes to the wire. Bet on it."]),
      T(['c', "{club} and {other}."], ['h', "{record} against {otherRecord}."], ['c', "Somebody's going to blink. I don't know who."]),
    ],
    'story.runaway': [
      T(['h', "{club} are {gap} {unit} clear of {other}."], ['c', "They'd have to collapse to lose it now."]),
    ],
    'story.basement': [
      T(['h', "At the bottom, {club}, {record}."], ['c', "{wins} wins. Their fans have stopped bringing signs."]),
    ],
    'story.rivalry': [
      T(['h', "{club} and {other} have met {met} times. {aw} wins to {bw}."], ['c', "And a lot of penalty minutes. These two hate each other."]),
      T(['c', "My favourite thing this month is {club} against {other}."], ['h', "{met} meetings, {close} decided by a goal."], ['c', "And the fights. Don't forget the fights."]),
    ],
    'story.upset': [
      T(['h', "{club} beat {other}, {score}."], ['c', "Nobody gave them a chance. Shows what we know."]),
    ],
    'guest.reporter': [
      T(['h', "{guest} is with us. What's the word?"], ['g', "A lot of guys are playing hurt. Some of them came back from the vat early."], ['c', "That's how you lose a season."]),
      T(['h', "{guest} joins us from rinkside."], ['g', "People around {club} are tense. They know the next week matters."], ['c', "They should be."]),
    ],
    'guest.reporter.hot': [
      T(['h', "{guest}, you were with {club} today."], ['g', "Loud room. Music on. {n} straight does that."], ['c', "Wait till they lose one."]),
    ],
    'guest.reporter.cold': [
      T(['h', "{guest}, what's it like around {club}?"], ['g', "Nobody talked. The coach threw a water bottle at a camera."], ['c', "{n} straight. I'd throw one too."]),
    ],
    'guest.former': [
      T(['h', "In the studio, {guest}."], ['g', "Thanks. Nice to be in a building and not bleeding."], ['c', "What do you see in {club}?"], ['g', "They skate well. They need someone to hit people."]),
      T(['h', "We're joined by {guest}."], ['g', "Hello. I can still feel the old injuries, even in the new body."], ['c', "Is it a tougher league now?"], ['g', "No. We were worse. Much worse."]),
    ],
    'guest.former.cold': [
      T(['h', "{guest}, what would you tell {club}?"], ['g', "Somebody needs to drop the gloves. That turns a room round."], ['c', "{n} straight losses. Worth a try."]),
    ],
    'guest.former.rivalry': [
      T(['h', "{guest}, you know rivalries."], ['g', "{club} and {other} is a good one. You can see it in how they skate past each other."], ['c', "With a stick out, usually."]),
    ],
    'guest.player': [
      T(['h', "On the line from the room, {player} of {team}."], ['g', "Hey. Still got ice in my skates."], ['c', "Talk about that goal in the {when}."], ['g', "I saw the goalie move early and put it where he wasn't."]),
      T(['h', "{player} joins us."], ['g', "Thanks for having me."], ['c', "Big night."], ['g', "The boys did the work. I just finished it."]),
    ],
    'ahead.intro': [
      T(['h', "Coming up on the slate."]),
      T(['h', "Here's what's next. {games} games."], ['c', "Good ones."]),
    ],
    ahead: [
      T(['h', "{when}, {away} at {home}."]),
    ],
    'ahead.first': [
      T(['h', "{when}, {away} at {home}. First meeting this month."], ['c', "{away} at {awayRecord}, {home} at {homeRecord}."]),
    ],
    'ahead.rematch': [
      T(['h', "{when}, {away} at {home}. The series is {aw} to {hw}."]),
      T(['h', "{when}, {away} visit {home} again."], ['c', "They've met {met} times. Expect penalties."]),
    ],
    'ahead.final': [
      T(['h', "{when}, the Cup. {away} against {home}."], ['c', "Everything on one night. Don't miss it."]),
    ],
    'ahead.pick': [
      T(['c', "I like {pick} in that one."]),
      T(['c', "{pick}. Better goaltending."]),
      T(['c', "Coin toss. I'll say {pick}."], ['h', "Bold."], ['c', "Not really."]),
    ],
    'ahead.story.hot': [T(['c', "Watch {club}. {n} straight and rolling."])],
    'ahead.story.cold': [T(['c', "{club} have to win that one. {n} straight losses is enough."])],
    'ahead.story.rivalry': [T(['c', "{club} and {other}. Somebody's going to the box early."])],
    'ahead.story.race': [T(['c', "With the race this tight, {club} can't afford to drop points."])],
    close: [
      T(['h', "That's The Sin Bin. I'm {host}."], ['c', "I'm {cohost}. Keep your head up."]),
      T(['h', "That's all for The Sin Bin."], ['c', "See you at the rink. Bring a helmet."]),
    ],
    'booth.leader': [
      T(['c', "Keep an eye on {player} tonight. {stat}, {rank} in the league."]),
      T(['h', "{player} dresses tonight."], ['c', "{stat}. Somebody needs to stand on him."]),
    ],
    'booth.around': [
      T(['h', "While they clean the ice, around the league. {games} other games today."]),
      T(['h', "Let's look at the rest of the league while the Zamboni's out."]),
    ],
    'booth.score': [
      T(['h', "{winner} beat {loser}, {score}."]),
      T(['h', "{winner} over {loser}, {score}."], ['c', "Two points they'll take."]),
      T(['h', "{loser} dropped one to {winner}, {score}."]),
    ],
    'booth.elsewhere': [
      T(['c', "One more thing from around the league."]),
      T(['h', "Elsewhere in the CPhL."]),
    ],
    'booth.next': [
      T(['h', "Next on the slate, {when}, {away} at {home}."], ['c', "Season series {aw} to {hw}."]),
      T(['h', "{when}, {away} visit {home}. Right here on KSAB5."]),
    ],
    'booth.next.first': [
      T(['h', "Next up, {when}, {away} at {home}."], ['c', "First time they've met this month."]),
      T(['h', "{when}, {away} visit {home} for the first time this month."]),
    ],
    'booth.end.series.level': [
      T(['c', "That squares the season series with {other}, {n} apiece."]),
    ],
    'booth.end.extend': [
      T(['c', "{n} straight for {club} now."]),
      T(['c', "{club} keep winning. That's {n} in a row."]),
    ],
    'booth.end.snapWin': [
      T(['c', "{club} finally get one. The skid ends at {n}."]),
    ],
    'booth.end.snapLoss': [
      T(['c', "{other} end {club}'s streak at {n}."]),
    ],
    'booth.end.series': [
      T(['h', "{club} lead the season series with {other}, {aw} to {bw}."]),
    ],
    'booth.end.race': [
      T(['c', "Big two points at the top. {club} gain on {other}."]),
    ],
    'booth.end.plug': [
      T(['h', "Every goal from today is on {show}, right here between games."]),
      T(['h', "Full highlights and the fights on {show}, coming up on KSAB5."]),
    ],
    'booth.hot': ["{club} come in on {n} straight wins."],
    'booth.cold': ["{club} have lost {n} straight. They need this one."],
    'booth.surge': ["{club} have won {w5} of their last five. They've turned it round."],
    'booth.slide': ["{club} have taken just {w5} of their last five. They're sliding."],
    'booth.race': ["{club} and {other} are {gap} {unit} apart at the top. Points matter now."],
    'booth.runaway': ["{club} are {gap} {unit} clear at the top. It's theirs to lose."],
    'booth.basement': ["{club} have {wins} wins this month. Long season for them."],
    'booth.rivalry': ["{club} and {other} have met {met} times, {aw} wins to {bw}. There's history here now."],
    'booth.upset': ["{club} beat {other} {score} not long ago. Don't count them out."],
  },
};

const now = String(Math.floor(Date.now() / 1000));
for (const def of [DEADBALL, PUCK]) {
  const row = {
    content: JSON.stringify(def, null, 1), created_at: now, description: `${def.name}: KSAB5's ${def.sport === 'hockey' ? 'Cluster Puck' : 'Deadball'} highlight show between games.`,
    id: def.id, name: def.name, tags: ['ksab5', 'sports'], type: 'magazine', updated_at: now,
  };
  writeFileSync(new URL(`../../content/media_graphics/${def.id}.json`, import.meta.url), JSON.stringify(row, null, 2) + '\n');
  console.log(`wrote content/media_graphics/${def.id}.json`);
}
