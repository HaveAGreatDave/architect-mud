// The Sin Bin, Tug and Rennie's Cluster Puck show between games (build-highlight-shows.mjs builds the row). The
// format and the rules are dead-reckoning.mjs's: `h` is Tug, `c` is Rennie, `g` the guest.
//
// Tug starts loud and stays there. Rennie was a defenceman, talks in short sentences and wakes up for a fight.
// When a player's killed they both stop joking.

const sides = { left: '{awayNick}', leftColour: '{awayPaint}', right: '{homeNick}', rightColour: '{homePaint}' };
export const CARDS = {
  flow: { label: 'WHO LED', gfx: [{ kind: 'flow', title: 'Who led', list: 'flow', ...sides, ticks: 'flowTicks', sub: '' }] },
  shots: { label: 'SHOTS ON NET', gfx: [{ kind: 'plot', title: 'Shots on net', field: 'field', list: 'marks', ...sides, sub: 'Big marks are goals' }] },
  stars: { label: 'THREE STARS', gfx: [{ kind: 'stars', title: 'Three stars', list: 'stars', row: '{tonight}', limit: 3 }] },
  star: { label: 'FIRST STAR', gfx: [{ kind: 'profile', who: 'gameStar', title: '', name: '', club: '', num: '', stats: [] }] },
  fights: { label: 'FIGHTS', gfx: [{ kind: 'stat', title: 'Fights', value: '{fightCount}', label: 'in one game', pips: '{fightCount}', sub: '{awayNick} and {homeNick}' }] },
  goals: { label: 'GOALS', gfx: [{ kind: 'stat', title: 'Goals', value: '{goalCount}', label: 'in one game', pips: '{goalCount}', sub: '{awayNick} and {homeNick}' }] },
  nets: { label: 'IN NET', gfx: [{ kind: 'versus', title: 'In net', left: '{awayGoalie.name}', leftColour: '{awayPaint}', right: '{homeGoalie.name}', rightColour: '{homePaint}', rows: ['Shots faced: {shotsHome} | {shotsAway}', 'Goals let in: {homeScore} | {awayScore}'] }] },
};

export const POOLS = {
  open: `
h (0.85 happy spread): Hockey fans! Welcome to {show}! I'm {host}!
c (0.35 amused): {cohost}. Turn your sets down.
h (0.7 laughing): Turn them up!

h (0.85 happy): It's {show}! Goals! Hits! Fights! And {cohost}!
c (0.35 amused): I like that I came after fights.
h (0.65 laughing): Everything comes after fights!

h (0.8 happy): You're in {show} with {host} and {cohost}! How are you, {cohostFirst}?
c (0.3): Good. Is that a new jacket?
h (0.65 happy): It is! What do you think?
c (0.35 amused): I think it's a jacket.

h (0.85 happy): Good evening, everybody! It's {show} on KSAB5, and I have had three coffees!
c (0.35 amused): Four. I counted.
h (0.7 laughing): Four coffees! Let's go!

h (0.8 happy): Welcome in! This is {show}! If somebody got hit today, we've got it on tape!
c (0.4 happy): Good. Play it.
h (0.65 laughing): Not yet! We've got to say hello first!
c (0.35 amused): Hello. Play it.

h (0.85 happy): Welcome to {show}! I'm {host}, and this is the only show in town with a penalty box!
c (0.35 confused): We don't have a penalty box.
h (0.7 laughing): You're sitting in it!

h (0.8 happy): Hello, hello, hello! It's {show}! {cohostFirst}'s already laughing!
c (0.4 laughing): You had the hiccups ten seconds ago.
h (0.7 laughing): I got rid of them!

h (0.85 happy): You found us! It's {show}, and we've got a big one! Say hi, {cohostFirst}!
c (0.35): Hi, {cohostFirst}.
h (0.7 laughing): He does that every time!`,

  'results.intro': `
h (0.75 happy): {games} games today! Let's run them down!
c (0.35): Start with the rough one.
h (0.65 laughing): Which one's the rough one?
c (0.35 amused): All right. Start anywhere.

h (0.75 happy): We've got {games} games to show you! Ready, {cohostFirst}?
c (0.35): I was born ready. Go.

h (0.75 happy): {games} games! I watched every second!
c (0.35 amused): You talked through every second.
h (0.65 laughing): I can do both!

if games = one
h (0.75 happy): Just one game in the books so far today, and I want to show you every bit of it!
c (0.35): Suits me. I liked it.`,

  'results.yesterday': `
h (0.65): Nobody's finished yet today, so we're going back to yesterday! {games} games!
c (0.35): Yesterday was good. People were angry.
h (0.65 laughing): That's how he rates a day!

h (0.65 happy): While we wait for tonight, here's what you missed yesterday!
c (0.35 amused): I didn't miss it. I was there.
h (0.55 amused): I'm talking to them, {cohostFirst}!`,

  'results.none': `
h (0.65): No finals yet! Nothing! Not one!
c (0.35 amused): So we go home?
h (0.65 laughing): We do not go home! We've got a whole show!

h (0.65 happy): The ice is still wet, folks! No scores yet!
c (0.3): Give it an hour.
h (0.6): I can't give it an hour! I'm on now!`,

  final: `
h (0.8 happy): Final at {venue}! {winnerThe} {w}, {loserThe} {l}!
c (0.35): {winnerThe} skated harder. Wasn't complicated.
h (0.65 happy): Roll the tape!

h (0.8 happy): {winnerThe} beat {loserThe}, {score}!
c (0.35): I'd have both those teams over for dinner. They hit everything.
h (0.65 laughing): Hide your furniture!

h (0.75 happy): {score}, and it's {winnerThe}!
c (0.35): {loserThe} had chances. They just couldn't bury one when it counted.
h (0.6): And that'll drive you nuts!
c (0.35 amused): It did me.

if l = 0
h (0.85 happy): A shutout! {winnerThe} blank {loserThe}, {score}!
c (0.45 happy): Somebody buy that goalie a drink.
h (0.7 laughing): Somebody buy him the bar!

if fightCount >= 3
h (0.85 happy): {fightsSaid}! We had {fightsSaid} in this one! Oh, and {winnerThe} won, {score}!
c (0.5 happy): He buried the score. Good man.

if comebackFrom >= 2
h (0.85 happy): {winnerThe} were {comebackSaid}, and they came all the way back! {score}!
c (0.45): You never stop skating. You stop, and that's when you lose.
h (0.7 happy): Say it louder!
c (0.45 amused): I said it fine.

if goalCount >= 9
h (0.85 happy): {goalsSaid}! {winnerThe} win it, {score}!
c (0.35): If you're a defenceman, don't watch this one with your kids.
h (0.7 laughing): I'm watching it with everybody!

h (0.8 happy): {winnerThe} over {loserThe}, {score}! You catch this one?
c (0.35): Caught all of it. I had my feet up.
h (0.65 happy): Then tell me who earned it!
c (0.35): {winnerThe} did. They were first to everything.

h (0.8 happy): {score}! {winnerThe} go home with two points!
c (0.35): And {loserThe} go home.
h (0.65 laughing): That's the other thing you can do!`,

  'final.close': `
h (0.9 happy): One goal! One goal in it! {winnerThe} {w}, {loserThe} {l}!
c (0.45): My hands are still sweating.
h (0.75 laughing): He grabbed my arm! I've got a mark!

h (0.85 happy): {winnerThe} hold on and beat {loserThe}, {score}! What a finish!
c (0.45): That last minute took about an hour.
h (0.7 happy): I lost my voice!
c (0.4 amused): You did not.

h (0.85 happy): How about this one! {winnerThe} by a goal! {score}!
c (0.4): One bounce. {loserThe} get one bounce and we're talking about them.

if overtime = true
h (0.95 happy spread): It went past sixty minutes! {winnerThe} win it in {endedIn}! {score}!
c (0.5 happy): Oh, I love that. Everybody's tired, nobody can skate, and somebody's got to be a hero.
h (0.75 happy): I was on my chair!
c (0.45 laughing): You were on my chair!

if leadChanges >= 2
h (0.85 happy): They kept trading the lead! Back and forth, all night, and {winnerThe} get it, {score}!
c (0.45): I had a headache and I didn't want it to stop.

h (0.85 happy): {score}! That is as close as it gets, and {winnerThe} take it!
c (0.4): I ate a whole bag of chips in the third. Didn't taste one.`,

  'final.blowout': `
h (0.8 happy): {score}! {winnerThe} put {score} on {loserThe}!
c (0.35): Ouch.
h (0.65 laughing): That's it? Ouch?
c (0.35 amused): Big ouch.

h (0.8 happy): {winnerThe} by {marginSaid}! They could not miss!
c (0.35): You know what you do when you're down that much?
h (0.55): What?
c (0.45 smug): Hit somebody.

h (0.8 happy): This got out of hand, folks! {winnerThe} {w}, {loserThe} {l}!
c (0.35): I've been on the wrong end of that. The coach doesn't even yell. That's the worst part.
h (0.55 surprised): He doesn't yell?
c (0.35): He just looks at you.

if fightCount >= 2
h (0.8 happy): {winnerThe} ran away with it, {score}, and then the gloves came off!
c (0.5 happy): Well, sure. What else is there to do?`,

  replay: `
h (0.8 happy): Here it is! {player}, {whenIn}! Look at this!
c (0.4): Oh, that's nice. Show me that again.

h (0.8 happy): Watch {player}! Watch him!
c (0.4): Nobody's on him. Why is nobody on him?`,

  'replay.hattrick': `
h (0.95 happy spread): That's three! {player} gets his hat trick, and look at the hats!
c (0.45 happy): I threw mine once. Never got it back.
h (0.75 laughing): You want it back?
c (0.4 amused): It was a good hat!

h (0.95 happy): Hat trick! Hat trick! {player}, {whenIn}!
c (0.45): You let a man score twice, that's bad luck. You let him score three, somebody should stand next to him.
h (0.75 laughing): Stand next to him! That's coaching!

h (0.95 happy spread): Three! {player} has three! Get your hat off!
c (0.45 amused): I'm not wearing one.
h (0.75 laughing): Get somebody's hat off!

c (0.45 happy): Here come the hats.
h (0.95 happy): {player}! A hat trick for {teamThe}!
c (0.45): Somebody threw a shoe. Look. There's always one.
h (0.75 laughing): How's he getting home?`,

  'replay.late': `
h (0.85 happy): It's late, it's tight, and here comes {player}!
c (0.45): Look at the legs. Everybody's dead out there but him.
h (0.9 happy): And he buries it!

if tied = true
h (0.9 happy): Time's running out on {teamThe}, and it's {player}! Tie game!
c (0.5 happy): I yelled at that one.
h (0.75 happy): You did! I've never heard you yell!
c (0.4 amused): I yell. I save it.

h (0.85 happy): {player}! {whenIn}! Are you kidding me?
c (0.45): Goalie's got no chance. He's looking through three guys.`,

  'replay.fight': `
h (0.85 happy): Here we go! {player} and {loserName}! Gloves off!
c (0.6 happy): Watch the left hand. Watch it. There!
h (0.9 happy): Oh! He felt that!
c (0.6 laughing): I felt that!

c (0.55 happy): This is my favourite part of the show.
h (0.75 laughing): I know it is! {player} and {loserName}, {whenIn}!
c (0.55 happy): Look at that. He's got the jersey up over his head. That's textbook!

h (0.85 happy): You wanted a fight? Here's your fight! {player} against {loserName}!
c (0.55): {loserName} swings first. Mistake.
h (0.7): Why's that a mistake?
c (0.55 smug): Keep watching.

h (0.85 happy): {player}! {loserName}! They've been at each other all night!
c (0.6 happy): Finally. Look at them. Nobody's even talking.
h (0.75 laughing): What would they say?
c (0.55 laughing): Not on television.

c (0.6 happy): Okay. Hold on. Turn this up.
h (0.8 laughing): He's moving his chair closer, folks!
c (0.6 happy): Right hand. Right hand. There it is!
h (0.85 happy): Down he goes!

h (0.85 happy): Here's the scrap from {whenIn}! {player} and {loserName}!
c (0.55): See how {playerLast} gets a good grip first? That's the whole fight.
h (0.7 happy): That's the whole fight?
c (0.55 amused): Well, that and the punching.

if punches >= 2
h (0.85 happy): Count them with me! {player} lands {punches}!
c (0.6 happy): I was counting. I got one more than that.
h (0.7 laughing): You always get one more!

h (0.8 happy): {loserName} drops the gloves, and {player} says yes please!
c (0.55 happy): Good manners.
h (0.75 laughing): That's manners?
c (0.55 happy): He asked. The man answered.

c (0.55 happy): I had this one going the other way.
h (0.8 happy): You picked {loserName}?
c (0.5 amused): I did. Then {playerLast} hit him.
h (0.75 laughing): That'll change your mind!`,

  'replay.death': `
h (0.4): We're going to show you this one. If you don't want to see it, look away now. {player}, of {teamThe}.
c (0.3 sad): He never saw him coming.
h (0.35): They worked on him right there on the ice.
c (0.3): He'll wake up in a vat. I still don't like it.

h (0.4 sad): {whenIn}, {teamThe} lost {player}.
c (0.3): Both benches stood up. Nobody told them to.
h (0.35): I noticed that too.

h (0.35): This is {player}. We thought about not showing it.
c (0.3): Show it. People should see what it costs.
h (0.3 sad): {whenIn}. He was gone before they got to him.`,

  'replay.decider': `
h (0.85 happy): And this is the winner! {player} for {teamThe}, {whenIn}!
c (0.4): He goes where it hurts. That's why he scores.

h (0.8): So where'd they win it?
c (0.45): Here. Watch {player}. {otherThe} never caught them again.
h (0.85 happy): In it goes!

c (0.4): I like this goal. It's ugly.
h (0.75 laughing): What's wrong with a pretty one?
c (0.4 amused): Nothing. This one counts the same.
h (0.8 happy): {player}, everybody! That put {teamThe} in front to stay!

h (0.85 happy): This is the one that does it! {player} for {teamThe}!
c (0.45): {goalie} would like that one back.
h (0.7 happy): He can't have it!

c (0.45): You want to know where they lost it? Right here.
h (0.85 happy): You want to know where they won it? Right here!
c (0.4 amused): Same place.

h (0.85 happy): {scoreThen} after this one, and {teamThe} never looked back!
c (0.4): {player} with the {shot}. Nothing fancy.
h (0.65 happy): I thought it was pretty fancy!`,

  'replay.ot': `
h (0.95 happy spread): Overtime! Next goal wins, and it's {player}! It's over! It's over!
c (0.55 happy): Look at them coming off that bench!
h (0.85 happy): I've got goosebumps! Look!
c (0.45 amused): Put your sleeve down.

h (0.95 happy): {player} in overtime! Good night! Drive home safe!
c (0.5): You see {otherThe} there? Just standing there. I've stood there.
h (0.6): What do you do?
c (0.4): You shake hands, you go in, and you don't say a word till the bus.

h (0.95 happy spread): Next goal wins! {player}! That's it! That's the game!
c (0.55 happy): Everybody in that building was standing.
h (0.85 happy): Everybody in this building was standing!
c (0.45 amused): I wasn't. I spilled my drink.`,

  toss: `
h (0.8 happy): Roll the tape! {player}, {whenIn}!
c (0.4): I've been waiting for this one.

h (0.75 happy): All right, let's see it! You ready, {cohostFirst}?
c (0.35): I've been ready since lunch.

h (0.75 happy): We've got the tape! {playerLast}, coming up!
c (0.35 amused): Then stop talking and play it.
h (0.65 laughing): I'm playing it!

c (0.4): Have we got the {playerLast} one?
h (0.75 happy): We've got the {playerLast} one! Here it comes!

h (0.75 happy): Sit down, everybody! You're going to want to see this!
c (0.35): They're sitting. They're at home.

h (0.7 happy): Here's how it went! Watch {teamThe}!
c (0.35): I'll be watching {otherThe}. Somebody has to.

c (0.35): Can we go to the tape?
h (0.7 laughing): Am I going on?
c (0.35 amused): A bit.

h (0.8 happy): To the tape! I love saying that!
c (0.35 amused): I know you do.`,

  'replay.goal': `
h (0.85 happy): {player} with the {shot}, {whenIn}! And it's in!
c (0.4): Slow it down for me. There. He doesn't even think about it.
h (0.7 happy): Neither would I!

h (0.85 happy): Here comes {teamThe}, and {player} scores!
c (0.4): Now watch the pass. That's {assist}. That's a really good pass.
h (0.7 happy): And {playerLast} still had to finish it!
c (0.35): Sure. But that's a really good pass.

h (0.8 happy): {player}! {clock} to go {whenIn}! Goal!
c (0.4): {goalie} saw it. He got there late, that's all.
h (0.65): What do you say to him?
c (0.35): Nothing. You tap his pads and you skate away.

c (0.4): This one's {playerLast}. Watch his feet.
h (0.85 happy): He's moving, he's moving, he shoots, he scores!
c (0.4): See? Never stopped skating.

h (0.85 happy): Oh, I like this one! {player} for {teamThe}!
c (0.4): Look at the defence. Where are they going?
h (0.65 laughing): For a coffee!
c (0.35 annoyed): I'd be yelling my head off.

if power = yes
h (0.85 happy): Power play for {teamThe}, and {player} puts it away!
c (0.4): You can't take that penalty. You just can't.
h (0.65): You took that penalty all the time!
c (0.4 amused): That's how I know.

if power = yes
c (0.4): {otherThe} are a man short here.
h (0.85 happy): And {player} makes them pay for it!
c (0.4): They moved it round till somebody was open. That's all a power play is.

if short = yes
h (0.9 surprised): {teamThe} are a man down, and {player} scores anyway!
c (0.5 happy): Now that's embarrassing. I love it.
h (0.75 laughing): Look at the other bench!

if many has
h (0.85 happy): {player} again! That's {many} for him!
c (0.4): You'd think somebody would go and stand next to the guy.
h (0.7 laughing): You'd think!

h (0.8 happy): Here's {player}, {whenIn}, with the {shot}!
c (0.4): That made it {scoreThen}.
h (0.65 happy): How about one more look?
c (0.4): Yeah, go on. It's a nice goal.

h (0.85 happy): Get up out of your seat! {player} scores!
c (0.35 amused): You were out of yours.
h (0.7 laughing): I was halfway down the stairs!
c (0.4): There, look at the {shot}. That's quick.`,

  'replay.save': `
h (0.85 happy): Look at this stop! {player}! How did he get there?
c (0.45 happy): He read it. Look, he's already moving.
h (0.7 happy): {shooter} can't believe it!

h (0.8 happy): {shooter} has him beat! No, he doesn't!
c (0.45): Watch it slow. He gets a piece of it, right there.
h (0.7 happy): What a save by {playerLast}!

c (0.45 happy): This is my guy. This is the best thing I saw all day.
h (0.75 happy): You're picking a save?
c (0.45): I'm picking this save.

if hand = glove
h (0.85 happy): {shooter} lets it go, and {player} snags it!
c (0.45 happy): Look at that glove. Just picks it out of the air.
h (0.7 happy): Like he's catching a bus!
c (0.35 confused): You don't catch a bus with a glove.

if hand = pad
h (0.8 happy): {shooter} with the {shot}, and {player} kicks it out!
c (0.4): Big leg. You've got to be able to do the splits for that.
h (0.65): Can you do the splits?
c (0.35 amused): Once.

h (0.8 happy): {player} stands on his head for {teamThe}!
c (0.45): {shooter} did everything right there. He got robbed.
h (0.7 laughing): Call the cops!

h (0.8 happy): It's {scoreThen}, and {shooter} has a chance to change that!
c (0.45): And {playerLast} says no.
h (0.7 happy): He said it nicely!
c (0.4): There. Look how square he is. That's just good goaltending.`,

  'replay.breakaway': `
h (0.9 happy): He's all alone! {shooter} is all alone! And {player} stops him!
c (0.5 happy): Just the two of them. That's the longest skate in the world.
h (0.75 happy): For which one?
c (0.4 amused): Both.

h (0.85 happy): Breakaway! {shooter} going in on {player}!
c (0.45): He waits. Watch {playerLast} wait. He doesn't bite on anything.
h (0.75 happy): And he shuts the door!

c (0.45): How'd he get behind everybody?
h (0.75 laughing): Ask the defence!
c (0.4 annoyed): I'd like to.
h (0.75 happy): {player} bails them out! What a stop!

h (0.85 happy): {shooter} with nobody near him! He's got to score! He doesn't score!
c (0.45): Stay up, stay up, stay up. There. That's {playerLast}. That's patience.

h (0.85 happy): One on one! {shooter} and {player}! Who've you got?
c (0.4 amused): Tug, I know what happens.
h (0.7 laughing): Pretend!
c (0.4): Fine. I've got the goalie.`,

  'replay.post': `
h (0.85 surprised): {player}! Off the post! Off the post!
c (0.45): You can hear it from the parking lot.
h (0.7 laughing): I did hear it from the parking lot!

h (0.8 happy): That's in! No! It hit the iron!
c (0.45): Slow it down. Look how close that is.
h (0.65 sad): Poor {playerLast}!
c (0.35): He'll be seeing that in his sleep.

c (0.4): {goalie} never saw this one.
h (0.8 happy): He didn't have to! {player} hits the post!
c (0.4): Goalies love the post. I knew one who used to talk to it.
h (0.65 surprised): What did he say?
c (0.4 amused): "Thank you."

h (0.8 happy): {player}, {whenIn}, and he rings one off the pipe!
c (0.4): An inch. That's all. An inch and it's a different game.
h (0.65 happy): I've lost bets by an inch!

h (0.8 happy): Beat the goalie! Didn't beat the post!
c (0.4): He had the whole net.
h (0.65 laughing): He found the one bit that isn't net!`,

  'replay.hit': `
h (0.85 happy): Oh! {player} runs right through {loserName}!
c (0.6 happy): That's a clean hit. Show it again. Show it again.
h (0.75 laughing): They're showing it again!

c (0.55 happy): Now we're talking. Watch {playerLast} line him up.
h (0.85 happy): Boom! {loserName} goes down!
c (0.55 happy): Keep your head up, son.

h (0.85 happy): {loserName} has the puck, and then he doesn't!
c (0.5 happy): He never looked. You've got to look.
h (0.7): Did you always look?
c (0.45 amused): I was usually the other guy.

h (0.85 happy): Here's {player}, {whenIn}, and hide the kids!
c (0.55 laughing): Oh, that's a big one.
h (0.75 happy): The glass is still shaking!

c (0.5): He's coming from a long way off, this fella.
h (0.8 happy): I see him! Does {loserName} see him?
c (0.55 laughing): No.

h (0.8 happy): {player} finishes his check, and I mean he finishes it!
c (0.5 happy): Shoulder down, feet planted. That's how you teach it.
h (0.65 laughing): You teach this?
c (0.45 amused): I'd teach anybody who asks.

h (0.85 surprised): Did you hear that? I heard that up here!
c (0.5 happy): {playerLast} on {loserName}. Right into the boards.
h (0.75 happy): Slow it down! Look at his helmet!
c (0.5 laughing): I'm looking at his face.

h (0.8 happy): {loserName}, meet {player}!
c (0.5 happy): They've met now.
h (0.7 laughing): They have met now!
c (0.45): He got up, though. Good for him.`,

  'replay.hit.hurt': `
h (0.5): Now this is a hard one to watch. {player} on {loserName}, {whenIn}.
c (0.4): He goes in awkward. You see it right away.
h (0.4): They stopped the game for this one.
c (0.35): That's {wound}. That's a long time off.

c (0.4): I don't like this hit.
h (0.5 surprised): You like every hit!
c (0.4): Not this one. {loserName}'s got his back turned to it.
h (0.4): He didn't come back out.

h (0.5): {loserName} leaves the game here. Here's how it happened.
c (0.4): Watch his arm. No, on second thought, don't.
h (0.4): That's {wound}, they told us.
c (0.35): He'll be sore for a while.

h (0.5): {player} catches {loserName}, and he stays down.
c (0.4): You know when they stay down. The building goes quiet.
h (0.4): It did. It went really quiet.`,

  'react.goal': `
c (0.4): You know what I like about that? He wanted it more.
h (0.7 happy): He always wants it!
c (0.35): Some nights you don't. Trust me.

h (0.75 happy): I could watch that all night!
c (0.35 amused): You did. You called me at two in the morning.
h (0.65 laughing): You picked up!

h (0.7 happy): Could you have stopped him?
c (0.4): In my day? Sure.
h (0.65 surprised): How?
c (0.45 amused): Two-hander.

c (0.4): If I'm {otherThe}, I show them that in the morning.
h (0.65): Before breakfast?
c (0.4): Before breakfast. They don't get breakfast.

h (0.75 happy): What do you do on a night like that, if you're {playerLast}?
c (0.4): You go home and you try to sleep, and you can't.
h (0.65 happy): I couldn't either!

h (0.7 happy): He makes it look easy!
c (0.4): It isn't.
h (0.65 laughing): I know it isn't! I've tried it!
c (0.4 amused): I know. I was there.`,

  'react.save': `
h (0.7 happy): That's a save and a half!
c (0.4): Buy him dinner. If he's your goalie, you buy that man dinner.

c (0.4): Goalies are strange people.
h (0.7 laughing): Every one of them!
c (0.4): You'd have to be. Would you stand there?
h (0.65 laughing): I'd stand behind the net!

h (0.7 happy): What's the shooter thinking there?
c (0.4): He's thinking about it right now. He's in bed thinking about it.

c (0.4): I roomed with a goalie once.
h (0.65): What was that like?
c (0.4 amused): Quiet. Then he'd yell "screen" at three in the morning.`,

  'react.post': `
h (0.7 sad): Do they give you half a goal for that?
c (0.35): No.
h (0.65 laughing): They should!

c (0.4): I hit four posts in one game once.
h (0.65 surprised): Four? What'd you do?
c (0.4 amused): Aimed at the fifth one.
h (0.65 laughing): There's only so many posts!

h (0.7 happy): So is that luck, or is that a bad shot?
c (0.4): Ask me who I'm cheering for.`,

  'react.hit': `
h (0.7 laughing): You're smiling!
c (0.5 happy): I'm not smiling.
h (0.7 laughing): Look at him! He's smiling!

c (0.5 happy): That's a lovely hit.
h (0.7): Would you get up from that?
c (0.45): I'd get up. I wouldn't know what day it was.

h (0.7): What's the biggest one you ever took?
c (0.45): I don't know. Somebody told me about it.
h (0.7 laughing): Was it bad?
c (0.4 amused): They said it was very good.

h (0.7 happy): My back hurts just looking at it!
c (0.4 amused): Your back hurts from that chair.
h (0.6): It's a terrible chair!`,

  'react.fight': `
h (0.75 happy): So who won that? Officially?
c (0.5): The fella who's still got his teeth.

c (0.5 happy): They'll have a drink together after.
h (0.7 surprised): Really?
c (0.5): Always. Best friends I've got, I fought every one of them.
h (0.7 laughing): You never fought me!
c (0.45 amused): It's early.

h (0.75 happy): Give me a score! Out of ten!
c (0.5): Seven.
h (0.65 surprised): Only seven?
c (0.5 amused): Nobody lost a shoe.

h (0.7 happy): Would you have jumped in there?
c (0.5): No. You leave two men alone when they're working.`,

  'react.death': `
h (0.35 sad): You all right, Rennie?
c (0.3): Yeah. Give me a second.

h (0.4): Did you ever lose a teammate on the ice?
c (0.3): Twice. Same guy.
h (0.35): Did he come back?
c (0.3): Both times. He wore a visor after that.

h (0.35): The club says he's in the vat now.
c (0.3): Good. I'll send something over.
h (0.35): What do you send?
c (0.3): Socks. Nobody thinks of socks.`,

  'react.grave': `
h (0.4): That's a tough one.
c (0.35): Yeah. It is.
h (0.4): We're thinking of him. Let's take a second.

c (0.35): His mother watches this show.
h (0.35 sad): Then hello to her. We hope he's all right.

h (0.4): You ever go in to see a guy after something like that?
c (0.35): Every time. You bring him a magazine. You don't know what to say, so you bring a magazine.`,

  react: `
h (0.7 happy): I can't get enough of that!
c (0.35 amused): I can. Show me another one.

c (0.4): That's good hockey.
h (0.65 happy): High praise!
c (0.35): It is, actually.

h (0.7 happy): Did you play with anybody like that?
c (0.4): I played against a few. I've still got the marks.

h (0.7 happy): That's going on my wall!
c (0.35 amused): You've got a wall for this?
h (0.65 laughing): I've got two walls!`,

  'top.intro': `
h (0.85 happy): It's the plays of the day! {count} of them, and I picked every one!
c (0.35 amused): I picked two.
h (0.7 laughing): He picked two!

h (0.85 happy): Time to count them down! The {count} best plays we've got!
c (0.4): Who decides?
h (0.7 happy): I do!
c (0.35 annoyed): Then I've got some questions.

h (0.8 happy): {count} plays, one winner! Here comes the countdown!
c (0.4): What does the winner get?
h (0.7 laughing): He gets to be on this show!
c (0.35): Poor guy.`,

  'top.call': `
h (0.8 happy): Number {rank}!

h (0.85 happy): Coming in at number {rank}!

c (0.45): Number {rank}. This is a good one.

h (0.8 happy): Here's your number {rank}!

if rank = one
h (0.95 happy spread): And here it is! Number one!

if rank = one
c (0.5 happy): Number one. I fought for this one.

c (0.4): Number {rank}. I'd have had it higher.

h (0.8 happy): {rank}! We're at number {rank}!`,

  banter: `
h (0.6): Can I ask you something? Did you eat my lunch?
c (0.35): What was it?
h (0.55): Egg salad!
c (0.35 amused): Then no.

c (0.35): You've got something on your tie.
h (0.55 surprised): Where?
c (0.35): There. It's mustard.
h (0.55 laughing): Has it been there the whole show?
c (0.35 amused): It was there yesterday.

h (0.65 happy): I went skating on my day off!
c (0.35): I heard.
h (0.6 surprised): Who told you?
c (0.4 amused): You fell on my neighbour.

c (0.35): Does your chair lean?
h (0.55): No! Why?
c (0.35): Mine leans.
h (0.6 laughing): You're leaning! Sit up!

h (0.6 happy): Somebody wrote in! They want to know how many times you've broken your nose!
c (0.35): Six.
h (0.6 surprised): All in games?
c (0.4 amused): One was a door.

c (0.4): My nephew wants to be a goalie.
h (0.65 happy): That's great!
c (0.35): Do you know what the pads cost?
h (0.6 laughing): Tell him to play the harmonica!

h (0.6): What'd you do last night?
c (0.35): Watched hockey.
h (0.6 laughing): You watched hockey all day!
c (0.35): That was work.

c (0.35): I tried that place you told me about.
h (0.65 happy): The dumplings! Did you like it?
c (0.35): I had the soup.
h (0.6 annoyed): I told you to get the dumplings!

h (0.65 happy): Do you ever miss it? Playing?
c (0.35): I miss about four minutes of it.
h (0.6): Which four?
c (0.4 happy): I'll tell you after. There's kids up.

c (0.35): Are you getting louder?
h (0.75): I don't think so!
c (0.35 amused): Okay.

h (0.6 happy): I got a haircut! You didn't say anything!
c (0.35): I noticed.
h (0.6): And?
c (0.35 amused): I noticed.

c (0.35): They moved my parking spot.
h (0.55 surprised): Where to?
c (0.35 annoyed): Farther away.
h (0.6 laughing): He's been mad about this all day, folks!`,

  why: `
card flow
if leadChanges >= 2
h (0.75 happy): Look at that line go! Up, down, up, down!
c (0.4): That's what my knees sound like.
h (0.7 laughing): That's not a sound!

card flow
if comebackFrom >= 1
h (0.75 happy): See where {winnerThe} were? {comebackSaid}! And look where they finish!
c (0.4): Somebody said something in that dressing room.
h (0.6): What do you think it was?
c (0.4 amused): I can't say it on television.

card shots
if shots >= 30
c (0.4): Here's every shot. {shotsAway} for {awayThe}, {shotsHome} for {homeThe}.
h (0.7 happy): Look at them all! The big ones went in!
c (0.4): See how close they are? You want to score, go stand there and get hit.

card shots
if shots >= 45
h (0.8 happy): {shots} shots on net! {shots}!
c (0.4): Those goalies are lying in a bath somewhere.
h (0.65 laughing): Two baths!
c (0.35 amused): I'd hope so.

card stars
if stars.1.name has
if gameStar.goals >= 1
if gameStar.assists >= 1
h (0.8 happy): Time for your three stars! {cohostFirst}, who've you got first?
c (0.4): {gameStar.name}. Easy.
h (0.65 happy): {gameStar.goalsSaid}, {gameStar.assistsSaid}! I can't argue!
c (0.4 amused): That's a first.

card stars
if stars.2.name has
h (0.8 happy): Three stars! {stars.0.name}! {stars.1.name}! {stars.2.name}!
c (0.4): Good list. I'd have put a defenceman on it.
h (0.65 laughing): You always want a defenceman on it!
c (0.4 amused): There's always one that earned it.

card star
if gameStar.goals >= 2
h (0.85 happy): What a night for {gameStar.name}! {gameStar.goalsSaid}!
c (0.4): He's playing mad. I like him mad.
h (0.65): Who made him mad?
c (0.4 amused): I didn't ask. He was mad.

card fights
if fightCount >= 2
c (0.6 happy): {fightsSaid}. Let's put that up. There it is.
h (0.75 laughing): You had them make a graphic!
c (0.6 happy): I asked nicely!

card goals
if goalCount >= 8
h (0.85 happy): {goalsSaid} in one game! Is that good hockey?
c (0.35 annoyed): No.
h (0.75 laughing): Is it fun hockey?
c (0.4 amused): Yeah. It's fun hockey.

card nets
if shots >= 25
if awayGoalie.name has
if homeGoalie.name has
h (0.65): Let's give the goalies some love! {awayGoalie.name} at one end, {homeGoalie.name} at the other!
c (0.4): I always bought my goalie lunch.
h (0.6): Every day?
c (0.4): Every day. You want him to like you.`,

  table: `
h (0.75 happy): Here's your table! {leaderThe} on top, {leaderRecord}!
c (0.35): {secondThe} next. They've got some skating to do.

h (0.75 happy): Standings! {leaderThe} lead the league!
c (0.35): And {lastThe} are on the bottom.
h (0.6): What do they need?
c (0.35): Goals. Saves. A bus that works.

c (0.35): Read me the top one.
h (0.7 happy): {leaderThe}! {leaderRecord}!
c (0.35): Now read me the bottom one.
h (0.5): {lastThe}. {lastRecord}.
c (0.35 amused): You didn't yell that one.

h (0.75 happy): Let's look at the big board! {leaderThe}, then {secondThe}!
c (0.35): I'd still like to see them play somebody in a bad mood.
h (0.65 laughing): Who's in a bad mood?
c (0.35): {lastThe}, I'd think.`,

  'table.close': `
if gap != no
h (0.8 happy): Look how close it is! {leaderThe}, then {secondThe}, and there's {gap} {unit} in it!
c (0.4): Then those two should fight.
h (0.7 laughing): They will! They play each other!

h (0.8 happy): I can't stand it! {leaderThe} and {secondThe} are right on top of each other!
c (0.4): Good. Nobody gets to take a night off.
h (0.65 happy): Do you ever take a night off?
c (0.35 amused): I'd like to.`,

  leaders: `
h (0.8 happy): Your scoring leader! {player}! {stat}!
c (0.4): I'd follow that man round all night.
h (0.65): And do what?
c (0.4 smug): Lean on him.

h (0.75 happy): Top of the pile, it's {player}, with {stat}!
c (0.4): He shoots from anywhere. He'd shoot from the parking lot.
h (0.7 laughing): I'd like to see that!

if second has
h (0.75 happy): {player} leads it, {stat}, and here comes {second}!
c (0.4): {second} hits, too. I'd take {second}.
h (0.65 surprised): Over the scoring leader?
c (0.4): I'd take the guy who hits.

c (0.4): Who's that at the top?
h (0.8 happy): That's {player}! {stat}!
c (0.4): Has anybody tried hitting him?
h (0.7 laughing): Everybody's tried hitting him!`,

  'story.intro': `
h (0.75 happy): Let's talk hockey! Who's hot, who's not!
c (0.35 amused): Did you just make that up?
h (0.65 laughing): I did! Just now!

h (0.7 happy): All right, {cohostFirst}, get it off your chest!
c (0.4): Thank you. I've been waiting.

c (0.4): I've got something to say.
h (0.7 happy): He's got something to say! Go!`,

  'story.hot': `
h (0.85 happy): {clubThe} have won {n} straight! Nobody can touch them!
c (0.4): Somebody should try hitting them.
h (0.65 laughing): That's your answer to everything!
c (0.4 amused): It works on everything.

c (0.4): {clubThe}. {n} in a row. You watch them come off the bus, they look bigger.
h (0.75 happy): They look about nine feet tall!

h (0.8 happy): {n} straight wins for {clubThe}! They are {place} in this league!
c (0.4): I called two of their guys today. They were eating steak.
h (0.65 happy): Good for them!
c (0.35): It was nine in the morning.`,

  'story.cold': `
h (0.6): Rough times for {clubThe}. {n} losses in a row.
c (0.35): You go in the room and nobody'll look at you.
h (0.55): So what do they need?
c (0.4): A fight. I'm serious. Get everybody mad at somebody else.

c (0.35): {clubThe} are holding their sticks too tight.
h (0.6): {n} straight losses! I'd be holding mine tight!
c (0.35): Then you don't score. You've got to have soft hands.
h (0.6 laughing): He's showing me his hands, folks. They're not soft.

h (0.55 sad): {n} in a row they've dropped, {clubThe}.
c (0.35): Good people over there, too. It'll turn.`,

  'story.surge': `
h (0.8 happy): Here come {clubThe}! {w5} of their last five!
c (0.4): I had them dead and buried.
h (0.65 laughing): You had them dead on this show!
c (0.4 amused): Well, turn the tape off.

c (0.4): You notice {clubThe}? {w5} of five.
h (0.75 happy): I noticed! I notice everything!
c (0.35 amused): What colour's my tie?
h (0.6 laughing): I'm not looking!`,

  'story.slide': `
h (0.6): What is going on with {clubThe}? {w5} of their last five!
c (0.4): They got comfortable. You get comfortable, you get hit.

c (0.35): I'm worried about {clubThe}.
h (0.6 surprised): You're worried? You never worry!
c (0.35): They stopped going into the corners. That's where it starts.`,

  'story.race': `
if gap != no
h (0.85 happy): What a race! {clubThe} and {otherThe}, {gap} {unit} apart!
c (0.4): I'd pay to see those two play.
h (0.7 laughing): You get in for free!
c (0.4 amused): I'd still pay.

h (0.8 happy): {clubThe}! {otherThe}! Who've you got?
c (0.4): Whoever's got the better goalie in the last week.
h (0.65): That's not an answer!
c (0.4 amused): That's the only answer.`,

  'story.runaway': `
h (0.75 happy): {clubThe} are {gap} {unit} clear at the top! Can anybody stop them?
c (0.4): Not from back there.

c (0.4): {clubThe} are getting bored.
h (0.65 laughing): Bored! They're {gap} {unit} in front!
c (0.4): That's what I mean. That's when you get caught.`,

  'story.basement': `
h (0.6): Dead last, {clubThe}. {record}.
c (0.35): I'll say this. They hit everybody.
h (0.6 laughing): They do hit everybody!
c (0.35 amused): So I watch them.

h (0.6): {clubThe} have {wins} wins on the board. That's all.
c (0.35): Their fans still show up. Same guys, same seats, same drum.
h (0.65 happy): I love that drum!
c (0.4 annoyed): I hate that drum.`,

  'story.rivalry': `
h (0.85 happy): {clubThe} and {otherThe}! They've met {met} times, and it gets meaner every time!
c (0.55 happy): Oh, it's lovely.
h (0.7 laughing): Lovely!

c (0.5 happy): Those two hate each other. I mean it. They hate each other.
h (0.75 happy): {clubThe} and {otherThe}! {met} times this month!
c (0.5): Put them in a parking lot and they'd do it for nothing.`,

  'story.upset': `
h (0.85 surprised): {clubThe} beat {otherThe}! {score}! Did you see that coming?
c (0.4): No. And I get paid to.

c (0.45 happy): My favourite thing this week? {clubThe} beating {otherThe}.
h (0.75 happy): {score}! That building was shaking!
c (0.4): Good for them. I hope they were out all night.`,

  'guest.reporter': `
h (0.75 happy): {guest} is here! You've been round the rinks! What've you got?
g (0.4): Well, I tried to talk to {clubThe}. They threw me out.
c (0.45 happy): Good.
h (0.7 laughing): Good?
c (0.4 amused): Means they've got something to hide.

h (0.75 happy): {guest} joins us from the KSAB5 sports desk! What are people saying out there?
g (0.4): Mostly that they're sore. I saw a man taping his own ribs.
c (0.4): Did he do it right?
g (0.45 laughing): I didn't check!`,

  'guest.reporter.hot': `
h (0.75 happy): {guest}! You were with {clubThe}! {n} straight! What's it like?
g (0.45 amused): Nobody's shaved. It smells like you'd expect.
c (0.45 happy): That's a winning room.
h (0.65 laughing): That's disgusting!
c (0.45 amused): That's a winning room!`,

  'guest.reporter.cold': `
h (0.6): {guest}, what's the feeling around {clubThe}? {n} losses in a row now.
g (0.35): Doors shut. Nobody's talking. One of the trainers gave me a sandwich and asked me to go.
c (0.35): That's a nice trainer.`,

  'guest.reporter.race': `
h (0.75 happy): {guest}! {clubThe} or {otherThe}?
g (0.45 amused): I've got to go back to both those buildings, Tug.
c (0.45 laughing): Smart.
h (0.65 laughing): Come on!`,

  'guest.former': `
h (0.8 happy): Look who it is! {guest}! {guestRole}! How are you?
g (0.45 happy): I'm good! I'm cold! Why's it so cold in here?
c (0.4 amused): He won't let them put the heat on.
g (0.5 laughing): It's colder than the rink!

h (0.8 happy): {guest} is in the building! You miss it?
g (0.5 happy): Every single day. I miss the noise.
c (0.4): I miss the hitting.
g (0.5 laughing): Of course you do. You did it to me!
c (0.45 amused): You had your head down.

h (0.75 happy): {guest}! Tell me something about {cohostFirst} I don't know!
g (0.5 amused): He used to sing in the shower.
c (0.45 annoyed): We're not doing this.
h (0.75 laughing): We are doing this!`,

  'guest.former.cold': `
h (0.65): {guest}, {clubThe} have lost {n} in a row. Fix it for them!
g (0.45): You go out, first shift, and you hit somebody. Anybody.
c (0.5 happy): See? See?
h (0.7 laughing): You two rehearsed this!`,

  'guest.former.rivalry': `
h (0.8 happy): {guest}, you've played in games like {clubThe} and {otherThe}! What's it like down there?
g (0.5): You don't sleep the night before. You don't eat. You just want somebody to look at you funny.
c (0.5 happy): That's it. That's exactly it.
h (0.65 surprised): You're both smiling! Why are you both smiling?`,

  'guest.player': `
h (0.8 happy): We've got {player} on the line! What a game! Can you hear me?
g (0.5 laughing): I think everybody can hear you!
c (0.45 laughing): I like him.
h (0.7 happy): Take us through it! What did you see?
g (0.45): I saw a gap, I shut my eyes, and I shot it.

h (0.8 happy): {player} of {teamThe} is with us! How do you feel?
g (0.45): Sore. Happy. Mostly sore.
c (0.4): Got ice on it?
g (0.4 amused): I've got ice on all of it.
h (0.7 laughing): Go lie down! Thanks for calling!`,

  'ahead.intro': `
h (0.75 happy): There's more! {games} games coming up, and I want to see all of them!
c (0.4): You will. I'm driving.

h (0.75 happy): What's next? {cohostFirst}, what's next?
c (0.4 amused): You've got the paper.
h (0.65 laughing): I've got the paper!`,

  ahead: `
h (0.75 happy): {when}, it's {awayThe} at {homeThe}!`,

  'ahead.first': `
h (0.75 happy): {when}, {awayThe} at {homeThe}! First time they've met this month!
c (0.4): Then somebody's going to have to say hello.
h (0.65 laughing): I know how you say hello!

h (0.75 happy): {awayThe} go to {homeThe}, {when}! They haven't played yet!
c (0.4): First shift of that'll be good. Everybody wants to find out.`,

  'ahead.rematch': `
if aw != nothing
if hw != nothing
h (0.8 happy): Again! {awayThe} at {homeThe}, {when}! That's {met} meetings already!
c (0.45 happy): {aw} wins to {hw}. And I'll bet somebody's still sore about one of them.

h (0.75 happy): They're at it again! {awayThe} at {homeThe}, {when}!
c (0.4): Did anybody apologise after the last one?
h (0.7 laughing): In this league?

h (0.75 happy): {when}, it's {awayThe} and {homeThe} one more time!
c (0.4): Somebody owes somebody.
h (0.65): Who owes who?
c (0.4 amused): They'll sort it out.`,

  'ahead.final': `
h (0.95 happy spread): The final! {awayThe}! {homeThe}! {when}! I can't sit down!
c (0.55 happy): Don't, then. That's the one. That's all of it.
h (0.85 happy): Best night of the month!`,

  'ahead.pick': `
h (0.65): Who've you got?
c (0.4): {pickThe}.
h (0.65): Why?
c (0.4 amused): They're meaner.

h (0.7 happy): Pick a winner!
c (0.4): {pickThe}. By two.
h (0.7 surprised): By two! I'm writing that down!
c (0.4 amused): Don't write it down.

c (0.4): I like {pickThe} in that one.
h (0.7 happy): So do I!
c (0.45 confused): Now I'm worried.`,

  'ahead.story.hot': `
c (0.4): {clubThe} have won {n} straight. Somebody's going to want to be the one that stops them.
h (0.75 happy): I can't wait!`,
  'ahead.story.cold': `
c (0.4): {clubThe} need that. {n} losses in a row. They'll come out swinging.
h (0.7 happy): Actually swinging?
c (0.45 happy): I hope so.`,
  'ahead.story.rivalry': `
c (0.5 happy): {clubThe} and {otherThe}. Bring a helmet.
h (0.75 laughing): To the seats?
c (0.5 happy): To the seats.`,
  'ahead.story.race': `
if gap != no
h (0.8 happy): {gap} {unit} between the top two, so {clubThe} can't slip up!
c (0.4): They'll feel it. Everybody's looking at the other score.`,

  close: `
h (0.8 happy spread): That's {show}! I'm {host}, that's {cohost}, and we love you!
c (0.35 amused): He loves you. I think you're fine.
h (0.7 laughing): Good night, everybody!

h (0.75 happy): We are out of time! {cohostFirst}, say something nice!
c (0.35): Wear a mouthguard.
h (0.7 laughing): That's {show}! Good night!

h (0.8 happy): Thanks for watching {show}! Same time, same jacket!
c (0.4 amused): Please, not the same jacket.
h (0.7 laughing): Same jacket! Good night!

h (0.8 happy): That's all the time we've got! {cohostFirst}, what are you doing now?
c (0.35): Going home.
h (0.7 laughing): Let's all go home! Good night from {show}!

h (0.8 happy): We've got to get out of here! They want the desk back!
c (0.35 amused): Let them have it. It wobbles.
h (0.7 laughing): Good night, everybody! This was {show}!`,
};
