// Home life — what an NPC does in their own kitchen when nobody needs them.
//
// The street-life half of this plugin gives PUBLIC space a rhythm. This is the
// private half: an NPC who is home and off-shift makes something, eats or
// drinks it, and clears up. It is the difference between an apartment that
// contains a person and an apartment where somebody lives.
//
// IT IS NOT A SIMULATION, and that is the entire design. The NPC does not hold
// a vessel, does not run the cook clock, does not resolve a recipe and does not
// own a single database row for any of this. It picks a plausible OUTCOME up
// front — a dish from cooking's catalogue, a drink from the drinks one — and
// then narrates three or four beats toward it. Nobody watching can tell the
// difference, and the whole feature costs one timer and no writes.
//
// The nouns come from the real catalogues, so a recipe added for players turns
// up in NPC life the same day, with no edit here.
//
// Rules, all of which exist because their absence looked wrong:
//   • Home only. An NPC cooking in a bar is a bartender working, not a person.
//   • Off-shift only — the same isNpcScheduledNow gate banter uses.
//   • One household routine per zone, so a shared flat doesn't have three
//     people all frying eggs in silence.
//   • A witness must be present, and is re-checked before every beat: this is
//     scenery for whoever is in the room, not a simulation running in the dark.
//   • AND NOT IN AN ACTUAL BLACKOUT. "Something is frying" in a room with no
//     supply is the one line that makes the whole layer read as broken, so a
//     dark zone starts nothing and an in-flight scene stops where it is. What
//     plays instead is blackout.js, which is the reaction to the thing that
//     just interrupted dinner.
import { world, getZonePlayers, getZone, getZoneFurniture, doorOnLink, setDoorCache } from '../../server/engine/world.js';
import { isDwellingZone } from '../../server/engine/zone-tags.js';
import { isHomeOf } from '../../server/engine/home-rooms.js';
import { sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { isNpcScheduledNow } from '../../server/engine/broadcast-bridge.js';
import { getEnvironmentState, getZoneTemperature } from '../../server/engine/environment.js';
import { feelOf } from '../../client/shared/comfort.js';
import { moveEntity } from '../../server/engine/ai-behaviour.js';
import { npcWashAtHome, grimeFactor } from '../../server/engine/hygiene.js';
import { query } from '../../server/models/db.js';
import { DISHES } from '../cooking/dishes.js';
import { DRINKS } from '../drinks/recipes.js';
import { isToilet, isShower, npcFixtureFor, npcSitToilet, npcLeaveToilet, npcShowerOn, npcShowerOff, npcDoneWithFixtures } from '../bodily/index.js';
import { zoneIsDark } from './blackout.js';
import { randInt } from '../../server/engine/util.js';
import { emit } from '../../server/engine/events.js';
import { isBanterBusy } from '../../server/engine/npc-banter.js';
import { startHomeTalk, isTalking, sulkingAt } from './home-talk.js';
import { drinkUp, tipsyOf } from './tipsy.js';

// Two or more at home spend most of the evening with each other: a household like that starts a talk instead of a
// solo scene most times, and after a talk they're back at it after a short break, not the long one a solo scene earns.
const TALK_CHANCE = 0.8;
const TALK_COOLDOWN_MS = [90_000, 4 * 60_000];

const START_CHANCE = 0.35;                 // per eligible zone, per tick
const COOLDOWN_MS = [8 * 60_000, 20 * 60_000];
const BEAT_GAP_MS = [12_000, 24_000];      // domestic time is slow time

const rand = arr => arr[Math.floor(Math.random() * arr.length)];

const zoneCooldown = new Map();   // zoneId → ts
const activeHome = new Set();     // zoneId mid-routine

// ── The scenes ───────────────────────────────────────────────────────────────
// {npc} and {thing} are filled per run. Each scene is a whole small story: the
// last beat matters as much as the first, because a person who cooks and never
// washes up reads as a machine that cooks.

const MEAL = [
  [`{npc} starts pulling things out of the cupboard with the air of someone who has already decided.`,
   `Something is frying. {npc} isn't watching it as closely as they should be.`,
   `{npc} sits down to {thing} and eats the first three mouthfuls far too fast.`,
   `{npc} washes up, badly, and leaves one pan to soak.`],
  [`{npc} reads the back of a packet for a while, then puts it down and does it their own way.`,
   `{npc} gets {thing} going, and the smell of it fills the room: better than it has any right to be.`,
   `{npc} eats standing up, out of the pan, which they would deny if asked.`],
  [`{npc} chops something with more force than the task requires.`,
   `{npc} tastes it, makes a face, and adds something else.`,
   `{npc} tastes it again and nods, grudgingly satisfied.`,
   `{npc} eats {thing} slowly, and for a few minutes looks like nothing much is wrong.`],
  [`{npc} opens the fridge, shuts it, opens it again, and takes out the same three things.`,
   `{npc} gets the {thing} on and leans against the counter to wait.`,
   `{npc} eats the {thing} at the table with a tablet propped against the salt.`,
   `{npc} scrapes the pan into the bin and runs water into it.`],
  [`{npc} finds the one clean pan, wipes it anyway, and puts it on the heat.`,
   `The {thing} catches. {npc} turns the heat down, too late, and stirs.`,
   `{npc} eats the {thing} anyway, burnt bits and all.`],
  [`{npc} cooks with the radio on, singing the half of the words they know.`,
   `{npc} burns a finger on the pan, swears, and holds it under the tap.`,
   `{npc} sits down with the {thing}, one hand still wrapped in a damp cloth.`],
  [`{npc} weighs two tins in their hands, puts one back, and opens the other.`,
   `{npc} makes the {thing} in one pot and eats it out of the same pot.`,
   `{npc} leaves the pot to soak with the spoon still in it.`],
];

const DRINK = [
  [`{npc} puts something on to boil and stands there waiting for it, doing nothing else at all.`,
   `{npc} settles down with {thing} and wraps both hands around it.`],
  [`{npc} makes {thing} with the unthinking economy of someone who has made a thousand of them.`,
   `{npc} drinks it too hot, winces, and drinks it too hot again.`],
  [`{npc} pours {thing}, considers it, and tops it up.`,
   `{npc} drinks without hurrying. Whatever the day was, it's over now.`],
  [`{npc} rinses a cup that was already clean enough.`,
   `{npc} makes the {thing} and stands at the window to drink it.`],
  [`{npc} reaches for a glass, changes their mind, and takes a mug instead.`,
   `{npc} drinks the {thing} in small sips, reading something on a tablet.`,
   `{npc} looks into the empty cup for a moment and decides against a second.`],
  [`{npc} makes the {thing} and forgets it on the side.`,
   `{npc} finds the {thing} again, cold, and drinks it anyway.`],
  [`{npc} gets two cups down out of habit and puts one back.`,
   `{npc} drinks the {thing} sitting on the edge of the bed.`],
];

const TIDY = [
  [`{npc} moves around the room putting things back where they go.`,
   `{npc} stops halfway through, loses interest, and sits down.`],
  [`{npc} picks up a sock, looks around for the other one, and gives up.`,
   `{npc} moves everything on the chair onto the bed, and everything on the bed onto the chair.`],
  [`{npc} wipes down the counter, then the cooker, then the counter again.`,
   `{npc} ties off the bin bag and leaves it by the door for later.`],
  [`{npc} sweeps the floor into a small grey pile.`,
   `{npc} looks for the dustpan, can't find it, and pushes the pile under the cupboard.`],
  [`{npc} folds a pile of washing on the bed, one shirt at a time.`,
   `{npc} puts the pile in a drawer that won't quite shut, and leans on it until it does.`],
  [`{npc} washes every cup in the place and lines them up on the drainer.`,
   `{npc} counts the cups, frowns, and goes looking for the missing one.`],
];

// One side of a call. The other side is left to the imagination, which is where it's funniest.
const PHONE = [
  [`{npc}'s tablet buzzes. They look at it, sigh, and answer. "Hi, Mum."`,
   `"Yes. Yes, I'm eating. No, not just noodles."`,
   `"I have to go, there's someone at the door." There isn't. {npc} hangs up and looks relieved.`],
  [`{npc} answers a call. "Hello? No. No, I don't want to extend my warranty."`,
   `"I don't own a car. I've never owned a car."`,
   `"How do you know my blood type?" {npc} hangs up and stares at the tablet for a while.`],
  [`{npc} takes a call and goes straight into a whisper. "I can't talk now."`,
   `"Because I can't." A pause. "Because I'm in the flat."`,
   `"Fine. Same place, same time. Bring the thing." {npc} hangs up and acts normal, badly.`],
  [`{npc} rings somebody and waits a long time. "Hi, it's me. I'm calling about the boiler."`,
   `"Yes, again." {npc} listens. "No, it's not making the noise now. It makes it at night."`,
   `{npc} does an impression of the noise down the phone, quite a good one.`],
  [`{npc} is on hold. Tinny music leaks out of the tablet.`,
   `{npc} hums along to the hold music without meaning to.`,
   `Someone answers. {npc} has forgotten what they were calling about.`],
  [`{npc} answers a call. "Speaking." Their face falls. "Oh. Oh, no."`,
   `"When did it happen?" A long pause. "Was it the goose again?"`,
   `{npc} hangs up, shakes their head, and goes back to what they were doing.`],
];

// What they're into. Each person has two or three of these (`interestsOf`: flags.interests if it's authored, or
// rolled off their id so it's the same every evening), and a hobby scene comes from one of theirs. So the man who
// builds model aircraft is always the one building them, and a regular who visits learns what he's like.
const INTERESTS = {
  models: [
    [`{npc} gets a model aircraft half built out of a shoebox and squints at the instructions.`,
     `{npc} glues their finger to the wing.`,
     `{npc} gets the finger free, and the wing comes with it.`],
    [`{npc} paints the tiny pilot for a model plane with a brush that's mostly one hair.`,
     `{npc} holds their breath for the eyes.`,
     `{npc} gives him a moustache he didn't have in the picture on the box.`]],
  guitar: [
    [`{npc} tunes an old guitar for a long time.`,
     `{npc} plays the first four notes of a song, gets the fifth wrong, and starts again.`,
     `{npc} plays the first four notes again, then puts the guitar down, satisfied.`],
    [`{npc} picks out a slow tune on the guitar with their eyes shut.`,
     `{npc} sings one line of it under their breath and stops, embarrassed.`]],
  painting: [
    [`{npc} sets up a little easel and starts painting the view out of the window.`,
     `{npc} steps back, tilts their head, and paints a boat in that isn't there.`],
    [`{npc} sketches the room in pencil on the back of an envelope.`,
     `{npc} rubs out the chair three times and draws it a fourth.`,
     `{npc} props the envelope against the kettle and looks at it from across the room.`]],
  puzzles: [
    [`{npc} lays out a jigsaw on the floor and sorts the edge pieces.`,
     `{npc} finds a piece that doesn't belong to this puzzle and holds it up to the light.`,
     `{npc} puts the stray piece in their pocket for later.`],
    [`{npc} does a crossword with a pen, confidently.`,
     `{npc} gets stuck on one clue and reads it out to themselves four times.`,
     `{npc} writes something in that doesn't fit and moves on.`],
    [`{npc} plays patience at the table, laying the cards out with a snap.`,
     `{npc} cheats, quietly, and wins.`]],
  knitting: [
    [`{npc} sits down to knit, and talks quietly to the needles.`,
     `{npc} holds up what they've made. It's either a scarf or a very long sock.`],
    [`{npc} darns a sock over a light bulb, very slowly.`,
     `{npc} holds the sock up. The darn is bigger than the hole was.`]],
  games: [
    [`{npc} plays a game on their tablet with the sound up.`,
     `{npc} loses, says "no" quite loudly, and starts again.`,
     `{npc} wins, and looks around for somebody to tell.`],
    [`{npc} sets up a chess problem from a book and stares at it.`,
     `{npc} moves a knight, takes it back, and moves it again.`,
     `{npc} turns to the answer at the back and says "oh, come on."`]],
  plants: [
    [`{npc} waters a row of seedlings on the windowsill and tells each one it's doing well.`,
     `{npc} pauses at the last one. "You, I'm worried about."`],
    [`{npc} repots a spider plant on a sheet of newspaper.`,
     `{npc} gets soil everywhere, then sweeps it into the new pot.`]],
  reading: [
    [`{npc} reads a library book with a bus ticket for a bookmark.`,
     `{npc} turns back a page to check something, then turns back two more.`],
    [`{npc} reads the paper from front to back, tide times included.`,
     `{npc} reads something out to the room. "Listen to this." Nobody does.`]],
  sport: [
    [`{npc} has the game on the radio, turned low.`,
     `Somebody scores. {npc} punches the air, then pretends they didn't.`],
    [`{npc} goes through the league table in the paper with a pen, doing sums in the margin.`,
     `{npc} works out that their team can still do it, if three other things happen.`]],
  radio: [
    [`{npc} turns the dial on an old scanner, slowly, through the static.`,
     `A voice comes through for a second, a dispatcher reading out a plate. {npc} writes it down.`,
     `{npc} looks at what they wrote and doesn't know why they wrote it.`],
    [`{npc} has a radio in bits on the table and a soldering iron going.`,
     `Something pops. {npc} blows on it and carries on.`]],
  writing: [
    [`{npc} writes in a notebook, covering the page with their other arm.`,
     `{npc} reads it back, tears the page out, and folds it very small.`],
    [`{npc} writes a letter, crosses out the first line, and starts again on a new sheet.`,
     `{npc} puts the finished letter in a drawer with a lot of other letters.`]],
  fitness: [
    [`{npc} does a few press-ups by the bed, counting out loud.`,
     `{npc} gets to seven and calls it ten.`],
    [`{npc} skips with a length of washing line in the middle of the room.`,
     `Somebody downstairs bangs on the ceiling. {npc} switches to sit-ups.`]],
  cooking: [
    [`{npc} reads a cookbook like a novel, licking a finger to turn the pages.`,
     `{npc} folds the corner down on a recipe they'll never make.`],
    [`{npc} feeds a jar of sourdough starter and talks to it like a pet.`,
     `{npc} sniffs it and nods. "Good boy."`]],
  collecting: [
    [`{npc} goes through a shoebox of bottle caps, sorting them by colour.`,
     `{npc} finds one they don't remember getting, and looks at it for a long time.`],
    [`{npc} pins a new beer mat on the board with the others.`,
     `{npc} straightens all of them, one by one.`]],
  birds: [
    [`{npc} watches the birds on the roof opposite through a pair of binoculars.`,
     `{npc} writes something in a little book. "Two."`],
    [`{npc} puts crumbs out on the windowsill and waits, very still.`,
     `A pigeon comes. {npc} looks disappointed in it.`]],
};
const INTEREST_KEYS = Object.keys(INTERESTS);
const HOBBY = INTEREST_KEYS.flatMap((k) => INTERESTS[k]);
// A stable roll off the id: FNV-1a with murmur3's finaliser, so ids a digit apart don't land together.
function idHash(id, salt = 0) {
  let h = (0x811c9dc5 ^ salt) >>> 0;
  for (const ch of String(id || '')) { h ^= ch.charCodeAt(0); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
export function interestsOf(npc) {
  const own = Array.isArray(npc?.flags?.interests) ? npc.flags.interests.filter((k) => INTERESTS[k]) : [];
  if (own.length) return own;
  const out = [], n = 2 + (idHash(npc?.id, 7) % 2);
  for (let i = 0; out.length < n && i < 16; i++) { const k = INTEREST_KEYS[idHash(npc?.id, i + 1) % INTEREST_KEYS.length]; if (!out.includes(k)) out.push(k); }
  return out;
}
const hobbyOf = (npc) => (npc ? rand(INTERESTS[rand(interestsOf(npc))]) : rand(HOBBY));

// Getting ready, or giving up on getting ready.
const GROOM = [
  [`{npc} trims their own fringe in a hand mirror.`,
   `{npc} evens up the left side, then the right side, then the left side again.`,
   `{npc} puts a hat on.`],
  [`{npc} tries on a shirt, looks down at it, and takes it off.`,
   `{npc} tries on a second shirt. Then the first one again.`,
   `{npc} goes with the first one, and looks like they regret it.`],
  [`{npc} cuts their toenails over the bin, mostly.`,
   `One flies off somewhere. {npc} looks for it, briefly, and gives up.`],
  [`{npc} irons a shirt on a towel on the table.`,
   `{npc} irons a crease into it that wasn't there before.`],
  [`{npc} does their hair in the reflection in the window.`,
   `{npc} gives a nod to the reflection, as if the two of them agree about something.`],
];

// Practising something they're going to say to someone else.
const REHEARSE = [
  [`{npc} stands in front of the mirror. "I'd like to talk about my wages."`,
   `{npc} tries it lower. "I'd like to TALK about my WAGES."`,
   `{npc} tries it a third way, loses their nerve, and goes and sits down.`],
  [`{npc} practises a speech to the empty room. "Thank you all for coming."`,
   `"He would have wanted..." {npc} stops. "No. He wouldn't have wanted any of this."`,
   `{npc} starts again from the top.`],
  [`{npc} rehearses an argument out loud, playing both sides.`,
   `{npc} wins the argument, and looks pleased.`,
   `{npc} thinks of the other side's best point, a bit late, and looks less pleased.`],
  [`{npc} says "no" to the mirror, firmly, a few times.`,
   `"No, I can't cover your shift." {npc} nods. "No. No, I can't."`],
];

// Something round the flat that needs fixing.
const DIY = [
  [`{npc} takes the front off a radio and looks inside it.`,
   `{npc} puts it back together with two screws left over.`,
   `{npc} turns it on. It works better than before, which annoys them.`],
  [`{npc} gets a stool down and changes a bulb, reaching up on tiptoe.`,
   `The stool wobbles. {npc} freezes, gets down, and decides the old bulb was fine.`],
  [`{npc} wraps tape round a dripping pipe under the sink.`,
   `{npc} wraps some more tape round it.`,
   `{npc} stands back. It still drips, but quieter.`],
  [`{npc} bleeds the radiator into a mug.`,
   `The radiator hisses, spits, and {npc} jumps back.`],
  [`{npc} takes a door off its hinges to fix the squeak.`,
   `{npc} spends some time getting it back on again.`,
   `{npc} opens and shuts the door. It still squeaks.`],
];

// Money: counting it, hiding it, worrying about it.
const MONEY = [
  [`{npc} counts out a pile of credit chits on the table, then counts it again.`,
   `{npc} gets a different answer the second time, and counts it a third time.`,
   `{npc} puts the pile in a sock and the sock in the freezer.`],
  [`{npc} goes through a stack of bills with a pen, crossing things off.`,
   `{npc} gets to the last one, reads it twice, and puts it at the bottom of the pile.`],
  [`{npc} checks their balance on their tablet, and puts the tablet face down.`,
   `{npc} checks it again a minute later, in case it's changed.`],
  [`{npc} finds a credit chit down the side of the sofa and holds it up like a prize.`,
   `{npc} goes back down the side of the sofa, looking for more.`],
];

// Looking at something: out of the window, at a screen, at a book.
const LEISURE = [
  [`{npc} lies on the sofa with their feet up, reading a paperback.`,
   `{npc} laughs at something in the book, then reads the line again.`,
   `{npc} falls asleep with the book open on their chest. A minute later they wake up and act like they didn't.`],
  [`{npc} puts some music on and does the washing-up in time with it.`,
   `{npc} dances a bit, then looks at the window to check no one saw.`],
  [`{npc} stands at the window watching the street.`,
   `{npc} watches someone fail to park for a while.`,
   `{npc} makes a small sound when they finally get in.`],
  [`{npc} sits on the floor with their back to the bed, scrolling.`,
   `{npc} shows the screen to nobody. "Look at this."`],
  [`{npc} lies flat on the floor in the middle of the room and looks at the ceiling.`,
   `{npc} stays there a while, then gets up as though nothing happened.`],
  [`{npc} does a few press-ups by the bed, counting out loud.`,
   `{npc} gets to seven and calls it ten.`],
  [`{npc} does some stretches, with a lot of noise for what they are.`,
   `Something in {npc}'s back clicks. They seem pleased about it.`],
];

// Late, and still up.
const NIGHT = [
  [`{npc} pads around in the dark, opens the fridge, and stands in its light.`,
   `{npc} eats something cold straight out of the container.`,
   `{npc} shuts the fridge quietly, as though somebody might be listening.`],
  [`{npc} can't sleep, and sits at the table with a glass of water.`,
   `{npc} starts writing a list, crosses most of it out, and leaves it.`],
  [`{npc} checks the lock on the door.`,
   `{npc} checks it again on the way back from the bathroom.`,
   `{npc} checks it a third time, and seems to feel better.`],
  [`{npc} is awake and on their tablet, and the screen lights up their face.`,
   `{npc} laughs at something, then covers their mouth.`],
];

// Up early, or trying to be.
const MORNING = [
  [`{npc} turns off an alarm, lies there, and turns off the second alarm.`,
   `{npc} gets up on the third alarm, and stands there for a while not doing anything.`],
  [`{npc} eats toast standing over the sink to save on crumbs.`,
   `{npc} looks at the time, swears, and leaves the crust.`],
  [`{npc} does up their boots, and then does up the other boot on the wrong foot.`,
   `{npc} sits down and starts again.`],
  [`{npc} hunts for their keys in every coat pocket.`,
   `{npc} finds the keys in their hand.`],
];

// Rare, and odd. The ones somebody watching will tell a friend about.
const ODD = [
  [`{npc} takes a small box out from under the bed, opens it, and checks what's inside.`,
   `{npc} counts whatever it is, nods, and slides the box back.`],
  [`{npc} talks to the ceiling for a moment. "If you're listening, the hot water's been off since Tuesday."`,
   `{npc} waits. Nothing happens. "Worth a go."`],
  [`{npc} takes a framed photo off the wall, looks at it, and turns it to face the wall.`,
   `{npc} turns it back round a minute later.`],
  [`{npc} practises a handshake with the coat stand.`,
   `{npc} does it again, firmer this time.`],
  [`{npc} finds a letter under the door, reads it, and puts it in the bin.`,
   `{npc} takes it back out of the bin and reads it again.`,
   `{npc} pins it to the fridge with a magnet.`],
  [`{npc} sets a little plate of food out on the windowsill.`,
   `{npc} watches it for a while, then puts it outside.`],
  [`{npc} gets a stick of chalk and draws a circle on the floor, then stands in it.`,
   `{npc} stands in the circle with their eyes shut.`,
   `{npc} opens their eyes, steps out, and rubs the circle away with a sock.`],
];

// The day after a row. {other} is the flatmate they fell out with (home-talk.js remembers who).
// A drink in the evening, the proper kind. Each counts toward how drunk they are (tipsy.js), which makes the
// next talk with a flatmate start hotter. The later ones are for somebody who's already had a few.
const BOOZE = [
  [`{npc} opens a beer and drinks the first third of it standing at the fridge.`,
   `{npc} sits down with the rest of it and puts their feet up.`],
  [`{npc} pours a measure of something brown, looks at it, and makes it a bigger measure.`,
   `{npc} drinks it slowly, with their eyes shut.`],
  [`{npc} finds half a bottle of wine at the back of the cupboard and doesn't bother with a glass.`],
  [`{npc} cracks open a can and holds it against their forehead for a second first.`,
   `{npc} finishes it and crushes the can one-handed.`],
];
const BOOZE_LATE = [
  [`{npc} opens another one and drops the cap behind the fridge.`,
   `{npc} spends a while trying to get the cap out with a fork.`],
  [`{npc} puts some music on too loud and sings along with the wrong words.`,
   `{npc} turns it down, then up again.`],
  [`{npc} tries to stand on one leg to prove something to nobody.`,
   `{npc} sits down quite suddenly.`],
  [`{npc} drafts a message to someone, reads it back, and deletes it.`,
   `{npc} writes it again, word for word, and sends it.`],
  [`{npc} eats cold beans out of the tin with a teaspoon.`,
   `{npc} tells the empty tin it was the best meal they've had all week.`],
];

const SULK = [
  [`{npc} washes up very loudly, in {other}'s general direction.`,
   `{npc} puts {other}'s mug at the back of the cupboard.`],
  [`{npc} makes one cup of tea, and doesn't ask {other} if they want one.`,
   `{npc} drinks it slowly, where {other} can see.`],
  [`{npc} sighs loudly, and waits to see if {other} heard.`,
   `{npc} sighs again, louder.`],
  [`{npc} moves {other}'s shoes from by the door to under the table.`,
   `{npc} looks at the shoes for a while, then moves them back.`],
];

// A flat past room temperature (client/shared/comfort.js). The further past it is, the more of the
// evening is about it. The supply is on, or homebodiesIn would have started nothing: this is a cold snap
// the heating can't keep up with, or a heatwave, not a blackout.
const CHILL = [
  [`{npc} rubs their arms and looks around for the draught.`,
   `{npc} pulls a blanket off the bed and wears it round their shoulders.`],
  [`{npc} blows on their hands.`,
   `{npc} puts a second jumper on over the first.`],
  [`{npc} checks the radiator with the back of a hand. It's barely warm.`,
   `{npc} stamps their feet and keeps their coat on.`],
  [`{npc} fills the kettle to have something warm to hold.`,
   `{npc} stands with both hands round the mug and doesn't drink it.`],
  [`{npc} shivers and shuts a window that was already shut.`,
   `{npc} pushes a rolled towel along the bottom of the door.`],
];
const HEAT = [
  [`{npc} opens the window as far as it goes. It doesn't help.`,
   `{npc} fans themselves with a takeaway menu.`],
  [`{npc} wipes their face on a sleeve.`,
   `{npc} runs the cold tap over their wrists for a while.`],
  [`{npc} peels their shirt away from their back.`,
   `{npc} stands in front of the open fridge until it starts to beep.`],
  [`{npc} drinks a glass of water in one go and fills it again.`,
   `{npc} holds the cold glass against their neck.`],
  [`{npc} tugs at their collar and looks at the window.`,
   `{npc} takes a layer off and leaves it on a chair.`],
];
const TEMP_CHANCE = [0.25, 0.75];   // of a scene being about the temperature: just past the edge, and at its worst

// ── The bathroom ─────────────────────────────────────────────────────────────
// The one domestic routine that is NOT pure narration, because it can't be: an
// ensuite is a real adjacent zone with a real door, so the NPC actually walks
// through it and comes back. That makes it the only routine a player can follow,
// walk in on, or find an empty room because of — which is the whole reason it's
// worth the extra machinery.
//
// It ends in npcWashAtHome(), the engine's existing abstract "someone who lives
// here keeps clean" reset. That call already happened invisibly every tick an
// NPC stood in their own home; this gives it somewhere to have happened.


const BATHROOM_GOING = [
  `{npc} gets up without a word and heads for the bathroom.`,
  `{npc} says "give me a minute" to nobody in particular and goes through.`,
  `{npc} pauses mid-thought, makes a face, and goes to the bathroom.`,
  `{npc} goes into the bathroom and shuts the door.`,
];
const BATHROOM_BACK = [
  `{npc} comes back drying their hands on their trousers.`,
  `A cistern refills somewhere behind the wall. {npc} reappears, unbothered.`,
  `{npc} returns, hair damp at the temples, looking marginally more like a person.`,
  `{npc} comes back in, wiping their face, and picks up exactly where they left off.`,
];

// zoneId → { id: bathroomZoneId | null, at: ts }. A dwelling's ensuite doesn't
// move, so the positive answer is cached forever; a NEGATIVE is re-checked
// occasionally, because a builder can plumb a bathroom in at runtime and the
// alternative is that flat never having one until the next restart.
const bathroomOf = new Map();
const NEGATIVE_TTL_MS = 10 * 60_000;

function bathroomFor(zoneId) {
  const hit = bathroomOf.get(zoneId);
  if (hit && (hit.id || Date.now() - hit.at < NEGATIVE_TTL_MS)) return hit.id;

  // A bathroom is a SUB-zone of this dwelling with a fixture in it. There is no
  // bathroom flag in the world data and inventing one would mean backfilling
  // twenty-odd rooms, so this asks the question the fixtures already answer.
  let found = null;
  for (const dest of Object.values(getZone(zoneId)?.exits || {})) {
    if (getZone(dest)?.parent_zone !== zoneId) continue;
    if (getZoneFurniture(dest).some(f => isToilet(f) || isShower(f))) { found = dest; break; }
  }
  bathroomOf.set(zoneId, { id: found, at: Date.now() });
  return found;
}

// WHAT THEY WENT IN FOR. A piss most of the time, a shower more often first thing or when they've let themselves
// go, the long sit now and then, and a wash at the basin when there's nothing else. Only what the room has: a
// shower room with no toilet gets showers.
const BATH_USE = {
  pee:    { ms: [12_000, 22_000], w: () => 5 },
  poop:   { ms: [40_000, 75_000], w: () => 1.6 },
  shower: { ms: [55_000, 100_000], w: (npc, phase) => (phase === 'dawn' || phase === 'morning' ? 4 : 1.2) + 4 * grimeOf(npc) },
  wash:   { ms: [10_000, 18_000], w: () => 1 },
  // first thing and last thing, at the basin
  teeth:  { ms: [35_000, 60_000], w: (npc, phase) => (phase === 'dawn' || phase === 'morning' ? 3 : phase === 'night' ? 4 : 0.15) },
};
function grimeOf(npc) { try { return grimeFactor(npc) || 0; } catch { return 0; } }
function pickBathUse(npc, bathId, phase, only = null) {
  const opts = (only ? [only] : Object.keys(BATH_USE)).map((k) => ({ k, f: npcFixtureFor(bathId, k) })).filter((o) => o.f);
  if (!opts.length) return null;
  let r = Math.random() * opts.reduce((n, o) => n + BATH_USE[o.k].w(npc, phase), 0);
  for (const o of opts) if ((r -= BATH_USE[o.k].w(npc, phase)) <= 0) return { intent: o.k, fixture: o.f };
  return { intent: opts[0].k, fixture: opts[0].f };
}
// Heard from the flat while the door's shut on them. Only the shower and the flush carry.
const BATH_HEARD = {
  shower: [`The shower comes on behind the bathroom door.`, `Water starts running in the bathroom.`],
  flush:  [`The toilet flushes.`, `A cistern empties and starts to refill.`],
};
const BATH_SEEN = {
  pee:    [`{npc} sits down on the toilet.`],
  poop:   [`{npc} sits down on the toilet and settles in.`],
  shower: [`{npc} turns the shower on and gets in.`],
  wash:   [`{npc} runs the tap and splashes water on their face.`],
  teeth:  [`{npc} brushes their teeth at the basin, staring at nothing in the mirror.`, `{npc} brushes their teeth, spits, and checks them in the mirror.`,
    `{npc} brushes their teeth with the tap running the whole time.`],
};
// The beats of the trip. ROOM (plugins/roomstage npc-life.js) walks the body to each on `npc.bathroom`, so the
// gaps are the walks: up to the door from wherever they were, through it, and over to the fixture.
const BATH_STEP = { toDoor: [7_000, 11_000], handle: 1_100, through: 2_400, toFixture: 2_600, toDoorIn: 2_800 };

// The door between the flat and its en-suite, if it has one, worked by hand: opened, then shut behind them.
// moveEntity opens and shuts a door within the one step, which nothing ever saw; here each is its own beat.
function bathDoor(zoneId, bathId) {
  const dir = Object.entries(getZone(zoneId)?.exits || {}).find(([, to]) => to === bathId)?.[0];
  const door = dir ? doorOnLink(zoneId, dir, bathId) : null;
  return door && door.hp > 0 ? door : null;
}
function setBathDoor(door, open, zoneId, npc, line) {
  if (!door || !!door.is_open === open) return;
  door.is_open = open ? 1 : 0;
  setDoorCache(door.id, door);
  emit('door.toggled', { zoneId: door.zone_id, targetZoneId: door.target_zone });
  // the sound, and ROOM's leaves move to it (plugins/roomstage lockTouched)
  emit('door.sfx', { door, zoneId, actorId: null, cue: open ? 'open' : 'close' });
  if (line) sendToZone(zoneId, { type: 'zone_event', message: line.replace(/\{npc\}/g, npc.name), refresh: true });
}

// Nobody else in there, and the bolt not across. A player who's gone in shuts the room to the household.
function bathroomFree(bathId, door, npcId) {
  if (getZonePlayers(bathId).length) return false;
  if ([...(world.zones.get(bathId)?.npcs || [])].some((id) => id !== npcId)) return false;
  return !(door && door.lock_state === 'locked');
}

// Bespoke rather than play(): the generic beat-runner aborts the moment the NPC
// isn't in the room any more, and being out of the room is the point of this one.
function playBathroom(zoneId, npc, bathId, only = null) {
  const { timePhase } = getEnvironmentState();
  const use = pickBathUse(npc, bathId, timePhase, only);
  const door = bathDoor(zoneId, bathId);
  if (!use || !bathroomFree(bathId, door, npc.id)) return false;
  activeHome.add(zoneId);
  const wasOpen = !!door?.is_open;
  const tell = (phase, more = {}) => emit('npc.bathroom', { zoneId, bathId, npcId: npc.id, phase, intent: use.intent, fixtureId: use.fixture.id, door: !!door, ...more });
  let over = false;
  const done = () => {
    if (over) return;
    over = true;
    npcDoneWithFixtures(npc.id);
    const n = world.npcs.get(npc.id);
    if (n) n._showering = false;
    if (n?._ai) n._ai.waitUntil = null;
    activeHome.delete(zoneId); startCooldown(zoneId);
    tell('end');
  };
  const say = (where, pool) => sendToZone(where, {
    type: 'ambient',
    message: `<span class="msg-ambient">${rand(pool).replace(/\{npc\}/g, npc.name)}</span>`,
    flavour: true,   // scenery — dropped at the Display Mode `log` rung
  });
  // Still theirs to carry on with: alive, awake, out of a fight, and where the last beat left them.
  const ok = (where) => {
    const n = world.npcs.get(npc.id);
    return n && !n._dead && !n._combatTargetId && !isBusyBeingUnconscious(n) && n.zone_id === where ? n : null;
  };
  const after = (ms, fn) => { const t = setTimeout(() => { if (!over) fn(); }, ms); t.unref?.(); };

  say(zoneId, BATHROOM_GOING);
  tell('going');
  after(randInt(BATH_STEP.toDoor[0], BATH_STEP.toDoor[1]), () => {
    const live = ok(zoneId);
    if (!live) return done();
    // somebody got in first: they try the door and give up
    if (!bathroomFree(bathId, door, npc.id)) {
      sendToZone(zoneId, { type: 'zone_event', message: `${npc.name} tries the bathroom door, finds it taken, and comes away.` });
      return done();
    }
    setBathDoor(door, true, zoneId, npc, `{npc} opens the bathroom door.`);
    tell('open');
    after(BATH_STEP.handle, () => {
      const n = ok(zoneId);
      if (!n || !moveEntity(n, bathId, getBroadcast(), query)) return done();
      const ms = randInt(BATH_USE[use.intent].ms[0], BATH_USE[use.intent].ms[1]);
      // Hold the behaviour graph off while they're in there, so the AI doesn't
      // decide mid-visit that this NPC is inexplicably away from home and path
      // them back out. Same lever sleep uses.
      if (n._ai) n._ai.waitUntil = Date.now() + ms + 20_000;
      tell('in');
      after(BATH_STEP.through, () => {
        if (!ok(bathId)) return done();
        setBathDoor(door, false, bathId, npc, null);
        if (door) sendToZone(zoneId, { type: 'zone_event', message: `The bathroom door shuts behind ${npc.name}.`, refresh: true });
        tell('close');
        after(BATH_STEP.toFixture, () => {
          if (!ok(bathId)) return done();
          const fid = use.fixture.id;
          // stripped for it, as ROOM draws them (roomstage dressedAs, `_showering`, RAM only)
          if (use.intent === 'shower') { const b = world.npcs.get(npc.id); if (b) b._showering = true; npcShowerOn(npc.id, bathId, fid); say(zoneId, BATH_HEARD.shower); }
          else if (use.intent === 'pee' || use.intent === 'poop') npcSitToilet(npc.id, bathId, fid, use.intent);
          if (getZonePlayers(bathId).length) say(bathId, BATH_SEEN[use.intent]);
          tell('use');
          after(ms, () => {
            const b = ok(bathId);
            if (!b) return done();
            if (use.intent === 'shower') { npcShowerOff(npc.id); b._showering = false; }
            // now and then they don't, and the bowl's the next person's problem
            else if ((use.intent === 'pee' || use.intent === 'poop') && npcLeaveToilet(npc.id, { flush: Math.random() < 0.88 })) say(zoneId, BATH_HEARD.flush);
            // The point of the trip. Rate-limited inside, so a short interval between
            // visits just means this one was only a toilet visit.
            npcWashAtHome(b);
            tell('done');
            after(BATH_STEP.toDoorIn, () => {
              if (!ok(bathId)) return done();
              setBathDoor(door, true, bathId, npc, null);
              tell('open');
              after(BATH_STEP.handle, () => {
                const m = ok(bathId);
                if (!m || !moveEntity(m, zoneId, getBroadcast(), query)) return done();
                if (getZonePlayers(zoneId).length) say(zoneId, BATHROOM_BACK);
                tell('out');
                // shut behind them as it was found; one that stood open is left open
                after(BATH_STEP.through, () => { if (!wasOpen) { setBathDoor(door, false, zoneId, npc, null); tell('close'); } done(); });
              });
            });
          });
        });
      });
    });
  });
  return true;
}

// A trip asked for from outside a scene: a resident on the Room Stage who needs the bathroom. False
// when the flat has none, somebody's in it, or something else is going on in the flat.
export function tripToBathroom(zoneId, npc) {
  if (activeHome.has(zoneId)) return false;
  const bath = bathroomFor(zoneId);
  if (!bath) return false;
  return playBathroom(zoneId, npc, bath);
}

// Getting ready for bed (`npc.bedtime`, server/engine/ai-behaviour.js AT_HOME_LIFE): teeth at the basin when the flat
// has a bathroom with one, or at the kitchen sink when it hasn't. Only played to somebody who's there.
const TEETH_SINK = [`{npc} brushes their teeth at the kitchen sink and spits in with the washing-up.`,
  `{npc} walks about the room with a toothbrush in their mouth, then spits in the kitchen sink.`];
export function bedtimeTeeth(zoneId, npc) {
  if (!getZonePlayers(zoneId).length || activeHome.has(zoneId)) return false;
  const bath = bathroomFor(zoneId);
  if (bath && npcFixtureFor(bath, 'teeth') && playBathroom(zoneId, npc, bath, 'teeth')) return true;
  sendToZone(zoneId, { type: 'ambient', message: `<span class="msg-ambient">${rand(TEETH_SINK).replace(/\{npc\}/g, npc.name)}</span>`, flavour: true });
  return true;
}

// A plausible thing to have made. Straight off the live catalogues, so anything
// authored for players shows up here for free — and both are filtered to what a
// person would plausibly knock together at home rather than the whole list.
function pickMeal() {
  const keys = Object.keys(DISHES).filter(k => (DISHES[k].difficulty || 9) <= 6);
  return DISHES[rand(keys.length ? keys : Object.keys(DISHES))].noun;
}

function pickDrink(phase) {
  // Morning wants coffee; late evening does not.
  const morning = phase === 'dawn' || phase === 'morning';
  const keys = Object.keys(DRINKS).filter(k => {
    const t = DRINKS[k];
    if ((t.difficulty || 9) > 6) return false;
    if (morning) return t.hot;
    return true;
  });
  return DRINKS[rand(keys.length ? keys : Object.keys(DRINKS))].noun;
}

// Asleep, out cold, or otherwise horizontal. A sleeping NPC narrated frying eggs
// is the one thing that breaks the illusion outright, and the engine already
// tracks all three states — this reads them rather than inventing a fourth.
const isBusyBeingUnconscious = (npc) =>
  !!(npc._ai?.homeSleeping || npc._ai?.dosedOut || npc.posture === 'lying');

// Home, off-shift, alive, awake, and not in the middle of something else.
function homebodiesIn(zoneId) {
  const zone = world.zones.get(zoneId);
  if (!zone) return [];
  // A KITCHEN, not a counter. Most of the cast has their own workplace registered
  // as home_zone, and cooking a meal on the shop floor is worse than saying
  // nothing — this is the same dwelling test the engine's passive ticker uses.
  if (!isDwellingZone(getZone(zoneId) || zone)) return [];
  if (zoneIsDark(zoneId)) return [];             // no supply, no dinner
  const out = [];
  for (const id of zone.npcs) {
    const npc = world.npcs.get(id);
    if (!npc || npc._dead) continue;
    if (!isHomeOf(npc, zoneId)) continue;          // this is their place, not a shift
    if (npc._combatTargetId) continue;
    if (npc.flags?.no_home_life) continue;         // the opt-out, for anyone it reads wrong on
    if (npc.flags?.animal) continue;               // a pet lives its own day (plugins/pets), not a person's evening
    if (isBusyBeingUnconscious(npc)) continue;     // asleep in the next room, not making dinner
    if (isNpcScheduledNow(npc.id)) continue;       // on shift — same gate banter uses
    out.push(npc);
  }
  return out;
}

// The rest of an evening at home, weighted, with the time of day and a fresh grudge leaning on it.
function soloScene(phase, sulking, npc = null) {
  const late = phase === 'night', early = phase === 'dawn' || phase === 'morning';
  const table = [
    [TIDY, 'tidy', 3], [PHONE, 'phone', 2], [null, 'hobby', 4], [GROOM, 'groom', 1.5], [REHEARSE, 'rehearse', 1],
    [DIY, 'diy', 1.5], [MONEY, 'money', 1], [LEISURE, 'leisure', 3], [ODD, 'odd', 0.6],
    [NIGHT, 'night', late ? 5 : 0], [MORNING, 'morning', early ? 5 : 0], [SULK, 'sulk', sulking ? 6 : 0],
  ];
  let r = Math.random() * table.reduce((n, t) => n + t[2], 0);
  for (const [pool, kind, w] of table) { if ((r -= w) <= 0) return { beats: pool ? rand(pool) : hobbyOf(npc), kind }; }
  return { beats: rand(TIDY), kind: 'tidy' };
}

function startCooldown(zoneId, ms = COOLDOWN_MS) {
  zoneCooldown.set(zoneId, Date.now() + randInt(ms[0], ms[1]));
}

function play(zoneId, npc, beats) {
  activeHome.add(zoneId);
  let i = 0;
  const step = () => {
    // Re-checked every beat: a routine performing to an empty room is a timer
    // burning for nobody, and an NPC who wandered off should stop cooking.
    const live = world.npcs.get(npc.id);
    // ...and re-checks unconsciousness with it: someone who lies down mid-routine
    // (or gets put down) stops cooking there and then rather than narrating the
    // rest of the meal from the floor.
    // ...and the supply with it: a blackout mid-scene ends the scene rather than
    // narrating the rest of the meal by touch.
    if (i >= beats.length || !getZonePlayers(zoneId).length
        || !live || live._dead || live.zone_id !== zoneId || live._combatTargetId
        || isBusyBeingUnconscious(live) || zoneIsDark(zoneId)) {
      activeHome.delete(zoneId);
      startCooldown(zoneId);
      return;
    }
    sendToZone(zoneId, { type: 'ambient', message: `<span class="msg-ambient">${beats[i++]}</span>`, flavour: true });
    if (i >= beats.length) { activeHome.delete(zoneId); startCooldown(zoneId); return; }
    setTimeout(step, randInt(BEAT_GAP_MS[0], BEAT_GAP_MS[1]));
  };
  step();
}

/**
 * One pass. Called from the ambient-life tick, so it inherits that tick's
 * idle-gating — no players, no candidates, no work.
 */
export function homeLifeTick() {
  const now = Date.now();
  const { timePhase } = getEnvironmentState();

  const candidates = new Set();
  for (const player of world.players.values()) {
    if (player.current_zone) candidates.add(player.current_zone);
  }

  for (const zoneId of candidates) {
    if (activeHome.has(zoneId)) continue;
    if ((zoneCooldown.get(zoneId) ?? 0) > now) continue;
    if (!getZonePlayers(zoneId).length) continue;
    if (Math.random() > START_CHANCE) continue;

    const folk = homebodiesIn(zoneId);
    if (!folk.length) continue;
    if (isTalking(zoneId)) continue;

    // Two or more at home: often they talk to each other instead (home-talk.js).
    if (folk.length >= 2 && !isBanterBusy(zoneId) && Math.random() < TALK_CHANCE) {
      activeHome.add(zoneId);
      startHomeTalk(zoneId, folk, {
        done: () => { activeHome.delete(zoneId); startCooldown(zoneId, TALK_COOLDOWN_MS); },
        bathroom: (who) => { if (!activeHome.has(zoneId)) tripToBathroom(zoneId, who); },
      }).then((ok) => { if (!ok && !isTalking(zoneId)) activeHome.delete(zoneId); })
        .catch(() => activeHome.delete(zoneId));
      continue;
    }
    const npc = rand(folk);

    // Which kind of evening this is. Meals cluster around meal times; a drink
    // is always plausible; tidying is the quiet filler that stops every routine
    // being about food.
    const mealtime = ['morning', 'midday', 'evening'].includes(timePhase);
    const roll = Math.random();

    // Checked first and deliberately rare: a flat with a bathroom gets the one
    // routine that leaves the room. Most homes have no ensuite and fall straight
    // through to the narrated half, exactly as before.
    if (roll < 0.12) {
      const bath = bathroomFor(zoneId);
      if (bath && playBathroom(zoneId, npc, bath)) continue;
    }

    let beats, kind;
    const feel = feelOf(getZoneTemperature(zoneId));
    if (feel && Math.random() < TEMP_CHANCE[0] + (TEMP_CHANCE[1] - TEMP_CHANCE[0]) * Math.abs(feel)) { beats = rand(feel < 0 ? CHILL : HEAT); kind = feel < 0 ? 'chill' : 'heat'; }
    else if (mealtime && roll < 0.3) { beats = rand(MEAL).map(l => l.replace('{thing}', pickMeal())); kind = 'meal'; }
    // evenings: a proper drink, and once they've had a few, the scenes that go with that
    else if ((timePhase === 'evening' || timePhase === 'dusk' || timePhase === 'night') && Math.random() < 0.3 + 0.15 * tipsyOf(npc)) {
      beats = rand(tipsyOf(npc) >= 2 ? BOOZE_LATE : BOOZE); kind = 'booze'; drinkUp(npc);
    }
    else if (roll < 0.42) { beats = rand(DRINK).map(l => l.replace('{thing}', pickDrink(timePhase))); kind = 'drink'; }
    else {
      const other = sulkingAt(npc);
      const pick = soloScene(timePhase, other && folk.includes(other), npc);
      kind = pick.kind;
      beats = pick.kind === 'sulk' ? pick.beats.map(l => l.replace(/\{other\}/g, other.name.split(' ')[0])) : pick.beats;
    }
    // a Room Stage open on this flat walks them to the cooker for it (plugins/roomstage/npc-life.js)
    emit('npc.home.scene', { zoneId, npcId: npc.id, kind });

    play(zoneId, npc, beats.map(l => l.replace(/\{npc\}/g, npc.name)));
  }
}

// Test seam — regress asserts the catalogues actually yield nouns.
export const _internals = {
  pickMeal, pickDrink, MEAL, DRINK, TIDY, CHILL, HEAT, isBusyBeingUnconscious,
  bathroomFor, bathroomOf, BATHROOM_GOING, BATHROOM_BACK, BATH_USE, pickBathUse, bathDoor, bathroomFree,
  PHONE, HOBBY, INTERESTS, interestsOf, GROOM, REHEARSE, DIY, MONEY, LEISURE, NIGHT, MORNING, ODD, SULK, soloScene,
};
