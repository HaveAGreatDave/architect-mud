# Parley: talking to NPCs in your own words

Status: phases 1, 2 and 4 built (beats included, the parser, the dialogue panel's box, ORACLE voicing, generic answers for everybody by personality, small talk on about a hundred everyday topics for everybody (with dancers and BLISS consorts in their own voice), and own lines for fourteen: Lowry Cormack, Imogen Cardew and Orion Thale at the Embassy Lounge, Molly Darton, Father Jerome, Grady Okonkwo, Wilf Treharne, Claude Merrin, Tom Budge, Oracle-9, Delia Kell, Ninian and Odile Sabbatini, and the chrome attendant, who answers in every intro room). Phase 3 is design.

You type what you like to somebody, and they answer what you meant. It works the way Façade (2005) did: no language model, only hand-written patterns that read a line as one of a couple of dozen acts, and hand-written answers chosen by who you are to them. It costs nothing per line and every answer is in the house voice.

## How you use it

- `say hey Lowry, rough night?` names him, so he answers.
- After `talk lowry`, or after one exchange, plain `say` lines go to him for 90 seconds without his name.
- In the dialogue panel (the 2D panel and a room in GLASS alike) a **Say something** box sits under the options. A line typed there is sent as `parley <npcId> <text>`, and his answer replaces the speech in the panel. The options stay, so the tree is still there.
- The box has a 🎤 button wherever the browser can recognise speech (Chrome and Edge on desktop and Android, Safari on Mac and iPhone). Tap it and talk: the words fill the box as you speak and the line is sent when you stop. It needs no setting, because it listens only after a tap, and it sends what was heard as is, without the command repairs in `js/dictation.js`. The Voice Input setting's mic by the command box also works for `say` lines.
- Text and log display modes use `say`; the answer is an ordinary say line.

Every answer is voiced: in the panel through `voiceLine` (npc-bubbles.js), and in the room as a `.speech-line`, which npc-bubbles voices for everybody who hears it. The action half of a line (`*sets the glass down.*`) is shown, not spoken.

## How a line is read

`plugins/parley/parse.js`, pure and sync:

1. Normalise: lowercase, contractions spelled out, common typing shortcuts (`u`, `thx`, `sup`) expanded, the NPC's own name removed.
2. Score every act's patterns; the highest weight wins. "not bad" and "not great" are turned the right way round.
3. Match the NPC's topics. A topic in a question, or in a line with nothing clearer in it, makes the act `ask_about`.
4. Nothing matched: `gibberish` (too few vowels, or a key held down) or `unknown`.

Acts: `ask_name`, `ask_job`, `ask_origin`, `ask_news`, `ask_advice`, `greet`, `farewell`, `thank`, `praise`, `insult`, `flirt`, `apologise`, `joke`, `complain`, `ask_feeling`, `order_drink`, `agree`, `disagree`, `ask_about`, `gibberish`, `unknown`.

## Who answers

Anybody who isn't an animal, unless their `flags.parley` is `false`. Their own lines come first; for an act they have nothing written for, [generic.js](../plugins/parley/generic.js) has plain lines by personality archetype (`bartender`, `vendor`, `chatty`, `gruff`, `quiet`, `guard`, `dealer` and their kin) over a base set, so anyone gives their name, says hello back and takes a thank-you.

Somebody with no `flags.parley` answers a `say` only when the line was clearly read; anything else gets their stock chitchat, as before. In the dialogue box they always answer, with a deflect if nothing else. The engine asks through the sync `npc.heard` hook, which is how a plugin claims a named line from the chitchat.

## When you ask for something

Before any of that, parley asks the other plugins whether the line is a request they'd take: the sync `npc.request` hook, with the NPC, the player and the parsed line. The first answer is what the NPC says. It works from `say`, the dialogue box and a talk already going, and it beats gossip and small talk. The first to use it is a chess regular: "fancy a game?" to John Akerson is a challenge ([systems-chess.md](systems-chess.md#a-tables-regular-as-the-only-opponent)). A plugin that wants one adds the hook and reads the line itself; parley knows nothing about chess.

## How they answer

`plugins/parley/react.js` looks up, in order: `insult_last` (the third insult in one conversation), `<act>:<topic>`, `ask_about:<topic>`, `<act>`, and finally `deflect`. A deflect is the NPC carrying on in character without having understood, which is what Façade got right: a confident dodge reads better than "I don't understand".

Each entry is a list of lines, or lists by relation tier (`stranger`, `known`, `familiar`, `close`, `wary`, `hostile`, `any`), falling toward neutral the same way `text_by_relation` does. A line isn't repeated in a conversation while there's a fresh one.

What it does to them, unless `effects.<act>` overrides it:

| Act | Effect |
|---|---|
| greet, ask_about | familiarity +1 |
| praise | warmth +2, happy |
| thank | warmth +1, happy |
| ask_feeling | warmth +1 |
| insult | warmth -6, angry (stronger each time) |
| complain | warmth -1, annoyed |
| flirt, joke | amused |
| apologise | warmth +3, only when they're cold to you |

A deflect changes nothing. A farewell or the third insult ends the conversation.

## Lines by room

A key with `@<room>` after it (`ask_about:next@zone_the_lattice`, `deflect@zone_the_collapse`) answers when the NPC is in that room, before the plain key. It's the authored room, so a player's instanced copy of it counts. It's for somebody who goes with you from room to room: the In Between's attendant walks you through the four intro rooms (plugins/prologue), and "what now?" gets the next step for the room you're both in.

## Beats

A beat is a short story an NPC tells a piece at a time, the way Façade's characters let things slip. `flags.parley.beats` is a list of `{ id, topic, act?, tier?, steps: [line, …], warmth?, mood? }`.

- It opens when a line touches its `topic` (or is its `act`) and the player stands at `tier` or better with them. Below that tier, the topic's ordinary lines answer, so a hint there ("Ask me about the Embassy when we know each other better") tells the player there's more.
- Each touch tells the next step, ahead of anything else they'd say about the topic. "and then?", "go on" and the like (the `continue` act) carry on the story the conversation is in the middle of.
- Every step is +1 familiarity and +1 warmth; the last gives `warmth` (default 5).
- Progress is the player flag `parley_beat:<npcId>:<beatId>`, read sync off the hydrated flag cache and written once per step, so a story carries on across visits. After the last step the ordinary lines come back.

Every one of the thirteen has at least one beat; Lowry, Imogen, Molly and Father Jerome have a second that opens only at `familiar`.

## In company

In [company.js](../plugins/parley/company.js), the way Façade's couple both reacted to you:

- **Overhearing.** Name somebody else in the room while you talk and they chip in: `react.overheard_<act>` (`overheard_insult`, `overheard_praise`), then `react.overheard`, then a generic line. An overheard insult costs warmth with them too. Once a minute per person, and one of them per line.
- **Handing off.** `flags.parley.defer: { topic: npcId | [npcId, …] }`. A question on that topic, with that person in the room, gets `react.defer:<topic>` or `react.defer` ("Ask {other}."), and the other answers it. Your next unnamed line goes to them. Compliments and remarks are never handed off.
- **Gossip.** `flags.parley.circle: [npcId, …]`. Insult somebody, or hear the whole of one of their stories, and everyone whose circle includes them brings it up at the start of your next conversation: `react.gossip_rude` (warmth -3, annoyed) or `react.gossip_story` (warmth +3), with `{other}` for who told them. Each listener says it once. RAM only, kept a day; a restart forgets it.

The other people's lines go to the room about a second apart, so ORACLE queues their voices behind the first rather than cutting it off.

The Embassy three (Lowry, Imogen, Orion) are one circle and hand poker to Orion and drinks to the bar; the Sabbatinis and Keel are another, and hull questions go to Keel.

## Sport, people and politics

Three things anybody talks about, whatever their own lines cover. Each is a module beside react.js, and react.js asks them in this order, after any beat and before the ordinary lines, unless the line hit one of the NPC's own topics or is clearly something else (an insult, a goodbye, a flirt, a drinks order). An NPC's own `react.person:<npcId>`, `react.politics:<topic>`, `react.politics` or `react.sports` wins over the generic answer.

**Other people** ([people.js](../plugins/parley/people.js)). Name somebody ("do you know Molly?") and they say what that person is to them. A first name alone counts when it's capitalised or the line is asking about somebody. Who's what comes from, strongest first: `flags.parley.knows: { npcId: kind }` on either side (`lover`, `crush`, `ex`, `rival`, `friend`, `family`, `boss`), `flags.kin` or one home and one surname (family), one home (flatmate), the outings network (friend), one workplace (workmate), else a stranger. Lovers, crushes and exes get a guarded answer below `familiar`. If the person's in the room, a look at them comes first.

**Politics** ([politics.js](../plugins/parley/politics.js)). The Ascendants, the Long Watch, the Wildblood, the Null, the Exodus, the Architect, and "which side are you on". Order members speak for their order; `flags.politics: { side, strength, open }` sets anybody by hand; everybody else is a hash of their id: about half Ascendant, a fifth quietly Long Watch, the rest out of it, each at strength 1 to 3. Nobody admits the Long Watch below `familiar`, and not then with an open Ascendant in the room. About a third of Ascendants keep it private until `familiar`. The Wildblood and the Null come up as what they do to the city; most are against both, to different degrees. Admitting a side to you is warmth (more for the Watch). The friend network uses the same sides: a housemate or workmate across the Ascendant and Watch line counts 0.15 of a tie, so they rarely end up in each other's circles.

**Sport** ([sports.js](../plugins/parley/sports.js)). A Cluster Puck or Deadball club by name or nickname, the league, the Cup or Curtain Call, or "did you see the game". `flags.sports_interest` (`none`, `casual`, `fan`) or a hash sets how much they care: about a third don't, a quarter are fans. Their club is sports-banter's, the one they cheer when the game's on. A fan hearing their own club is pleased (warmth, happy); their rival gets a face. If another fan in the room backs a different club, they join in for two or three turns, likeliest and loudest for the rival's fan; when both clubs are in this month's final (sportsleague's `cupFinalists`), it's five turns.

## Small talk

Anybody can chat about everyday things, whatever their own lines cover. [smalltalk.js](../plugins/parley/smalltalk.js) reads it and the lines live in `plugins/parley/talk/`:

- `asks.js`: the shape of a question whatever it's about ("do you like X", "what do you think of X", "have you ever", "what's your favourite", "would you rather", "what if", "is it true"). These weigh least, and `{thing}` echoes what was asked with "my" and "your" swapped.
- `everyday.js`: weather, temperature, time, day and season (read live from the clock and the tile's weather), sleep, food, drink, smoking, drugs, work, money, home, neighbours, the area, the city, leaving, safety, the police.
- `life.js`: family (their real `flags.kin`), kids, a partner (their real `lover` in `knows`), love, friends, pets, music, the feeds, books, games, age, health, looks, augments.
- `big.js`: the past, the future, god, death, fear, happiness, machines; "tell me a joke", "a story", "a secret", "what do you think of me" (by tier); and how the player says they feel ("I'm tired", "I'm broke", "I'm lost").
- `prefs.js`: tastes. Favourite colour, number, place, smell and sound; morning or night, hot or cold, sweet or savoury, city or country, cash or bank; dream and worst job, superpower, desert island, last meal, ideal date, pet peeve, guilty pleasure, tidy or messy, early or late, art, the sky.
- `beliefs.js`: what they believe. Ghosts, aliens, conspiracies, fate, time travel, living forever, clones, chrome, machine rights, privacy, the rich, charity, stealing, revenge, honesty, loyalty, marriage, money or happiness, the young, rules, war, science, school, whether people are good, fighting, meat, and whether the city will get better. The orders and the Architect stay in politics.js; a clear small-talk line (weight 0.95 and up) isn't handed to politics, so "do you believe in ghosts" is ghosts.
- `more.js`: extra ways of asking each of the above. Add a phrasing there, not a new topic.
- `roles.js`: dancers (`personality: stripper`) and BLISS consorts (`flags.consort`) have their own lines for most topics, and topics only they have: the club, the stage, tips, private dances, the rules, customers and their stage name; the arrangement, the agency and "did you miss me". A consort is warm at `familiar` and up (their keeper) and taken with anybody else. Nothing explicit.

What somebody thinks of a topic is a stance picked by a hash of their id, so their view of the rain holds between visits; `flags.parley.stance: { rain: 'hates' }` sets it. Gruff, quiet and stoic people use the `terse` lines, guards and police `duty`, robots `robot`, and the chatty mix in `warm`. An NPC's own `react['small:<topic>']` beats the generic lines, and `react['small:<topic>:answer']` their reply to your answer.

A line ending in a question asks you back. For the next minute a plain answer ("yes", "no", "I love it") gets that topic's `yes`, `no` or `answer` line and a point of warmth.

Small talk never takes a line that's clearly an insult, a flirt, an apology, thanks, a goodbye, a drinks order, "and then?" or a name question, and never one that hits the NPC's own topics. A topic only some people have keeps what the line was before as `baseAct`, so "nice place" is praise to everybody but a dancer.

## Joining their conversation

Two NPCs talking to each other in the room is the engine's banter (`server/engine/npc-banter.js`). A library thread can name the small-talk topic it's about in its `topic` column (`rent`, `sleep`, `ghosts`), and then you can join in. While the scene runs, or for 30 seconds after it ends, a `say` that names nobody and isn't to your current partner goes to the pair when it's about the topic or takes a side:

- **A remark on the topic.** Parley reads it as the topic or a near one (`RELATED` in [banter-join.js](../plugins/parley/banter-join.js): money for rent, the city for leaving), or it uses a word they've said. The one who didn't speak last answers with their own stance, through the ordinary `react()`.
- **Agreeing or disagreeing.** "I agree", "you're right", "no way", "rubbish" (read by `sideOf`, so "rubbish" here is a disagreement, not an insult). Whoever spoke last answers whether you backed them up (`REPLY`, worded by what they already think of you), and the other one says how they took it (`SIDED`).

What it does to you with each of them (`swayFor`) depends on their own stance on the topic (`stanceOf`, the same opinion they give if you ask them) and on how they already see you:

| Their tier | You agreed with their view | You didn't |
|---|---|---|
| close, familiar | warmth +3 | -1 |
| known, stranger | +2 | -2 |
| wary | +1 | -3 |
| hostile | +1 | -4 |

A lukewarm stance (`meh`, `shrug`, `unsure` and the like) halves it, and a topic with no stances counts three quarters; a real reaction never rounds to nothing. The one who spoke last also gets a point of familiarity. The other one counts it by their own stance: if they think the same as the speaker, backing the speaker backs them too, at half; if they think differently, backing one is crossing the other.

The scene's next line waits 8 seconds (`pauseBanter`), and the one who answered becomes your partner, so your next lines carry on with them. A greeting, an insult, thanks or a line about something else is left alone, so two players talking in a bar don't get the NPCs joining in. A thread with no `topic` can't be joined.

## Names

Nobody knows your name until you tell them ([names.js](../plugins/parley/names.js)). Until then a `{name}` in any line is how they'd address a stranger (friend, mate, pal; love for the warm, babe for a dancer, citizen for a guard, picked once per NPC), and a line that needs your name is left out of the pool while there's another.

You tell them by:

- typing it: "I'm Dave", "my name's Dave", "call me Ace", "the name's Bond", "it's Dave". "I'm X" counts only when X is your own name or written with a capital, so "I'm tired" stays a feeling (`introOf` in parse.js, with a list of words that are never names);
- answering their question. A stranger asks after a hello about half the time ("And you are?", the `ask_your_name` lines), and after telling you theirs; a bare name in the next minute is the answer;
- the Introduce option at the bottom of their dialogue root, worded a different way for each NPC ("Name's Dave.", "I don't think we've met. Dave."), gone once they know you.

Whatever you said sticks, a false name included: the player flag `knows_name:<npcId>`, written once. Say a different one later and they notice (`introduce_other`). A friend (`familiar` and up) knows your real name anyway. "What's my name?" or "do you remember me?" is `ask_my_name`: they say it, or admit they don't know and ask. Lines: `introduce`, `introduce_again`, `introduce_other`, `ask_your_name`, `ask_my_name`, `ask_my_name_unknown`, in generic.js by personality or an NPC's own `react`. `{old}` is the name you gave before.

Approach openers use the same name, so a friend comes over saying it and somebody who has only seen you around doesn't.

Dialogue trees outside parley still print your handle where they use it.

## When they start it

[plugins/approach](../plugins/approach/README.md) has people come up to you: a friend out in public, or the resident of a home you walked into. It opens the panel on their line under the id `approach:<npcId>`, and calls `beginTalk(player, npc, topic)` from parley's index.js, which makes them the one your unnamed `say` lines go to and marks their question asked (`setAsked`), so your answer is read against `approach_public` or `approach_home` in `talk/approach.js`. `parley approach:<npcId> <text>` from the box is answered under the same id.

## Hints

Now and then an answer carries a hint at something else they'd talk about, never a line telling you what to type: a glance at the set, a name dropped, a pin straightened. Sources are `flags.parley.hints` (a list of lines), the `hint` on a beat they haven't finished and you're close enough to hear, then the generic tells for sport, close people and politics. 18% of answers, at most two a conversation, never after an insult. See [hints.js](../plugins/parley/hints.js).

## Writing one

Everything is `flags.parley` on the NPC's content file; no code. See Lowry's in [content/npcs/npc_embassy_barkeep.json](../content/npcs/npc_embassy_barkeep.json).

```json
"parley": {
  "topics": { "embassy": ["embassy", "hotel", "this place"] },
  "react": {
    "greet": { "stranger": ["*looks up.* Evening, valued guest."], "familiar": ["{name}. Your stool missed you."] },
    "ask_about:embassy": ["Used to be the best hotel north of the Basin."]
  },
  "deflect": ["*polishes the glass harder.* I'll pretend you said something nice."]
}
```

Lines are short and loose, written to [house-voice.md](reference/house-voice.md). No HTML: lines are escaped.

## Read tier

No reads from the database. A beat step is the one write: one `player_flags` row per step told. The relation comes off the live player, the mood off the cached NPC, the lines off the NPC row loaded at boot. Who you're talking to and which lines were used are RAM only and gone after 90 seconds quiet.

## Next

- Phase 3: a dev panel bench (type a line, see the act, topic and answer) and a RAM log of lines nobody could read, to grow the patterns from.
