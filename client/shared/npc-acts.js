// What an emote line says somebody is doing, as an act the Room Stage can draw (actor3d.js ACTOR_ACTS turns
// the act into a clip for how they are: on their feet, sitting or lying). The text world says it in words, and
// whoever has the room open sees the body do it. Pure, so a gate reads it.
//
// The line is the one the text game prints, its name already taken off the front: "wipes down the counter."
// First match wins, so the narrow ones come before the broad ones: "nods off" before "nods", "leans against"
// before "leans", "writes" before "counts".

const P = '(?:his|her|their|a|the)';
const ACTS = [
  // playing a guitar: first, since a song is sung over it and taking one down isn't rummaging
  ['guitar', /\b(strums?|strumming|guitar|picks? out (a|the) (tune|chords?|melody))\b/],
  // at a card table (plugins/gametable GameTable._gesture): before 'tap', 'toss' and 'lean' can take them
  ['rap', /\b(raps?|knocks?) (on )?the (felt|table)\b/],
  ['muck', /\bmucks?\b/],
  ['chips', /\b(slides?|pushes|push|shoves?) (chips|a stack|the whole stack)\b/],
  ['deal', /\bdeals? (them|the cards|a card|out)\b/],
  ['doze', /\b(doz(es?|ing)|nods? off|snor(es?|ing)|naps?|drifts? off|falls? asleep)\b/],
  // frightened (plugins/ambient-life panic.js, plugins/burglary): narrower than 'cower', 'phone', 'look' and 'laugh'
  ['callcops', new RegExp(`\\b(calls? the (police|cops)|dials? (the police|the cops|emergency)|into the (phone|comm)|on the (phone|line) to the (police|cops)|police on the line|precinct nine's on the line)\\b`)],
  ['startle', new RegExp(`\\b(startles?|jumps? (back|a mile)|jolts?|comes? up off|nearly jumps out of ${P} skin)\\b`)],
  ['handsup', new RegExp(`\\b(hands? up|raises? both hands|puts? ${P} hands up|holds? up both hands)\\b`)],
  ['backoff', /\b(backs? (off|up)|edges? away|steps? back|backs? into the)\b/],
  ['scream', /\b(screams?|shrieks?|yells? for help|wails?)\b/],
  ['plead', /\b(begs?|pleads?|pleading)\b/],
  ['scan', /\b(looks? (wildly|frantically) (round|around|about)|looks? for a way out|eyes? the door|darts? a look)\b/],
  ['shaken', new RegExp(`\\b(sags? against|shaky breath|still shaking|${P} hand (pressed )?(to|on) ${P} chest)\\b`)],
  // somebody with nothing to do, narrower than 'look' and 'rub'
  ['think', new RegExp(`\\b(chin (in|on) ${P} hand|strokes? ${P} chin|rests? ${P} chin)\\b`)],
  ['hair', new RegExp(`\\bruns? a hand (back )?through ${P} hair\\b`)],
  ['whistle', /\bwhistles?\b/],
  ['nails', new RegExp(`\\b(looks? at|picks? at|inspects?|examines?) ${P} (nails|fingernails)\\b`)],
  ['cower', new RegExp(`\\b(cowers?|flinch(es)?|backs? away|ducks?|shields? ${P} (face|head)|throws? ${P} arms up)\\b`)],
  ['laugh', /\b(laugh(s|ing)?|chuckles?|cackles?|giggles?|snickers?|guffaws?)\b/],
  ['cough', /\b(coughs?|hacks?|splutters?|wheezes?)\b/],
  // a dancer taking a layer off and putting it back on (plugins/strippers): before 'tug' ("peels") and 'adjust'
  ['redress', /\b(back on|back over|back together|pulls? (his|her|their) clothes back)\b/],
  ['strip', /\b(slips? off|peels? .+ off|peels? off|steps? out of|unhooks?|unzips?|down to nothing)\b/],
  // anybody else getting changed (plugins/roomstage npc-life): plain, after the dancer's 'strip'
  ['undress', new RegExp(`\\b(gets? changed|changes? (out of|into)|takes? ${P} clothes off|gets? undressed)\\b`)],
  // too hot and too cold, and the small things somebody does with nothing to do: all narrower than what follows
  // ("wipes their face" isn't cleaning, "blows on their hands" isn't smoke, "does a few squats, counting" isn't the till)
  ['swelter', /\bfans? (himself|herself|themselves|themself)\b/],
  ['brow', new RegExp(`\\b(wipes?|mops?) ${P} (face|forehead|brow)\\b`)],
  ['tug', new RegExp(`\\b((tugs?|pulls?) at ${P} collar|peels? ${P} shirt)\\b`)],
  ['blow', new RegExp(`\\b(blows?|breathes?) (on|into) ${P} (cupped )?hands\\b`)],
  ['stoop', /\b(picks? (something|it|them|a \w+) up off|stoops?|bends? down)\b/],
  // on a press bench (plugins/roomstage npc-life 'press', actor3d liePress): before 'reach' takes "presses the"
  ['press', /\b(bench[- ]?press(es|ing)?|press(es|ing)? the bar|does a set on the bench|racks? the bar)\b/],
  ['exercise', /\b(does (a few |some )?(slow )?squats|press-ups|push-ups|sit-ups)\b/],
  ['rub', new RegExp(`\\brubs? ${P} (eyes|face)\\b`)],
  ['knuckles', new RegExp(`\\bcracks? ${P} knuckles\\b`)],
  ['rock', new RegExp(`\\brocks? on ${P} heels\\b`)],
  ['tap', /\btaps? a foot\b/],
  ['roll', new RegExp(`\\brolls? ${P} neck\\b`)],
  ['smoke', /\b(smokes?|cigarettes?|cigars?|lights? up|lights? a|drags? on|takes? a drag|vapes?|blows? smoke|ashes)\b/],
  // a drunk (plugins/patrons): before 'drink' and 'pour', so "throws up the drink" is sick, and a fight before 'grab'
  ['retch', /\b(throws? up|is sick|vomits?|retch(es)?|heaves?|chunders?|spews?|brings? it all back up)\b/],
  ['punch', /\b(swings? (at|for)|throws? a punch|punch(es)?|clocks?|lamps?|takes? a swing)\b/],
  ['reel', /\b(reels?|takes? (it|the punch|one) on the (jaw|chin|nose)|staggers? back)\b/],
  ['squareup', /\b(squares? up|puts? (his|her|their|its) fists up|gets? in [^.]{0,30}face|shoves?)\b/],
  ['stumble', /\b(trips?|stumbles?|staggers?|lurches?|falls? over)\b/],
  ['sway', /\b(sways? on (his|her|their|its) (feet|stool|seat)|weaves?|wobbles?|lolls?)\b/],
  // behind a bar (plugins/bartender's lines): before 'drink', since "pours a drink" isn't drinking one
  ['pint', /\b(pulls? (you |him |her |them )?(a|another|two|three) (pint|half|beer)s?|draws? (a|another) (pint|beer))\b/],
  ['mix', /\b(shakes? (up )?(a |the |another |your )?(cocktail|martini|shaker|tin|drink)s?|mix(es)? (a|the|you|another|up)|muddles?|strains? (it|the|a))\b/],
  ['slide', /\bslides? (a |the |your |it |another |his |her )?(\w+ )?(down|across|along) the (bar|counter)\b/],
  ['eye', /\b(holds? (a|the) bottle (up )?to the light|checks? (the|a) (bottle|level))\b/],
  ['pour', /\b(pours?|tops? (it |you |him |her |them )?up)\b/],
  ['polish', /\b(polish(es)?|buffs?)\b/],
  ['drink', new RegExp(`\\b(drinks?|sips?|swigs?|gulps?|takes? a pull|knocks? back|nurses? ${P}|downs ${P})\\b`)],
  ['eat', /\b(eats?|chews?|bites? into|munch(es)?|nibbles?|wolfs?|takes? a bite)\b/],
  ['wipe', /\b(wipes?|scrubs?|mops?|dusts?|cleans?)\b/],
  // a stockman (actor3d.js shelveCrate): a crate up onto a stack
  ['shelve', /\b(stacks?|lifts?|shelves?|heaves?) (a|the|another) (crate|box)\b/],
  ['wash', /\b(rinses?|wash(es)?|runs? the tap|fills? a glass)\b/],
  ['stir', /\b(stirs?|fries|cooks?|chops?|seasons?|flips? the)\b/],
  // what a show's stage directions ask for (data/scripts/*.bsm): bigger than anything a barman does
  ['spread', new RegExp(`\\b(spreads? ${P} arms|arms (wide|out)|throws? ${P} arms (wide|out|open))\\b`)],
  ['holdup', /\b(holds? (it |them )?(up|aloft)|aloft|produces?|brandish(es)?)\b/],
  ['toss', /\b(throws?|toss(es|ing)?|flings?|hurls?|chucks?|slops?|fires? in|drops? (a|the|it|his|her|their) )/],
  ['slam', /\b(slams?|slaps?|pounds? (on|the|his|her|their)|thumps?|bangs? on)\b/],
  ['reach', new RegExp(`\\b(reach(es)?|press(es)? (the|a)|pushes the|claps? (him|her|them) on|pats?|tightens?|flips? to)\\b`)],
  ['grab', /\b(grabs?|seiz(es?|ing)|wrench(es)?|yanks?|hauls?)\b/],
  ['flex', /\bflex(es|ing)?\b/],
  ['point', /\b(points?|jabs? a finger|gestures? (at|to|toward))\b/],
  ['clap', /\b(applauds?|claps?)\b/],
  ['wink', /\bwinks?\b/],
  ['barsmoke', /\b(smok(es|ing) at the bar|leans? on the bar with a (cigarette|smoke))\b/],
  ['slouch', /\b(slouch(es|ed|ing)?|lounges?|sprawls?|leans? back (against|on))\b/],
  ['leanin', /\bleans? in\b/],
  ['lens', /\b(at|into|to) the (camera|lens)\b/],
  ['stare', /\b(stares? (into|as|at (?!nothing))|staring|sits? very still|does not move|motionless|has not blinked)\b/],
  // and changing what they've got on
  ['adjust', /\b(adjusts?|straightens? (his|her|their)|tugs? at|pulls? on|changes? (back )?into|strips? down|takes? a layer off|puts? (it|a second \w+) on)\b/],
  ['brace', /\b(barricad\w*|back against|braces? (himself|herself|themselves))\b/],
  ['enter', /\b(enters?( the frame)?|steps? into (frame|shot))\b/],
  ['rummage', /\b(takes? out|opens a|takes .+ off|rummages?|roots? (around|through)|digs? (around|through)|goes through|looks? (in|through|for)|searches|opens the|takes .+ out of|feels? around)\b/],
  ['write', /\b(writes?|scribbles?|jots?|signs? (something|a|the)|fills? (in|out))\b/],
  ['count', /\b(counts?|tallies|the till|the cash|a roll of notes)\b/],
  ['phone', /\b(phones?|texts?|thumbs? through|messages?|calls? someone)\b/],
  ['read', new RegExp(`\\b(reads?|flicks? through|leafs? through|newspaper|tablet|scrolls?|checks? ${P} (screen|list|ledger))\\b`)],
  ['dance', new RegExp(`\\b(danc(es?|ing)|sways?|bobs? ${P} head|taps? ${P} (foot|feet)|shimm(y|ies)|hums?|sings? [^.]{0,40}?\\b(to|under) (himself|herself|themselves|themself|${P} breath))\\b`)],
  ['shiver', new RegExp(`\\b(shivers?|shudders?|rubs? ${P} (hands|arms)|blows? on ${P} hands|stamps? ${P} feet)\\b`)],
  ['shrug', /\bshrugs?\b/],
  ['stretch', new RegExp(`\\b(stretch(es)?|cracks? ${P} (back|neck|knuckles)|rolls? ${P} shoulders)\\b`)],
  ['yawn', /\byawns?\b/],
  ['sigh', new RegExp(`\\b(sighs?|groans?|lets? out a breath|exhales?|arm over ${P} eyes)\\b`)],
  ['scratch', /\bscratch(es)?\b/],
  ['time', new RegExp(`\\b(checks? ${P} (time|watch)|glances? at ${P} watch)\\b`)],
  ['wave', /\bwav(es?|ing)\b/],
  ['fold', new RegExp(`\\b(folds? ${P} arms|arms folded|cross(es)? ${P} arms)\\b`)],
  ['wait', new RegExp(`\\b(leans? (against|back)|waits?|drums? ${P} fingers|taps? ${P} fingers|stares? at nothing)\\b`)],
  ['lean', /\b(leans? (on|over|across|forward))\b/],
  ['nod', /\bnods?\b/],
  ['look', /\b(looks? (around|about|up|out|down|over|at)|watch(es)? as|glances? (around|about|over|up|at the door)|peers?|keeps? an eye|watches the)\b/],
];

// The act a line describes, or null.
export function actOfLine(line) {
  const t = String(line || '').toLowerCase();
  for (const [act, re] of ACTS) if (re.test(t)) return act;
  return null;
}
export const NPC_ACTS = ACTS.map(([act]) => act);

// Whose line it is: the longest name in `names` that the line starts with, then a space. Null if nobody's.
export function speakerOf(line, names) {
  const t = String(line || '');
  let best = null;
  for (const n of names) if (n && t.length > n.length && t.startsWith(n + ' ') && (!best || n.length > best.length)) best = n;
  return best;
}

// The face a line says somebody has, or null: a mood off client/shared/expressions.js. A stage direction
// ("Gil sighs.", "Dot stares at Nan.") is read for its feeling, the way actOfLine reads it for the body;
// first match wins, so the narrow ones come first. Only what the words plainly say: most lines are null.
const MOODS_OF = [
  ['crying', /\b(cries|crying|sobs?|weeps?|tears? (up|in (his|her|their) eyes))\b/],
  ['laughing', /\b(laughs?|laughing|cackles?|guffaws?|howls? with laughter|cracks? up|giggles?|chuckles?)\b/],
  ['shocked', /\b(gasps?|gapes?|jaw drops|stares? in horror|goes? white|recoils?)\b/],
  ['afraid', /\b(flinch(es)?|cowers?|trembl(es?|ing)|backs? away|shrinks? back|panics?)\b/],
  ['angry', /\b(glares?|scowls?|snarls?|seethes?|fumes?|bristles?|slams?|bangs?|thumps?|kicks? the)\b/],
  ['disgusted', /\b(grimaces? in disgust|recoils? from|sniffs? (it|the)|wrinkles? (his|her|their) nose|gags?)\b/],
  ['grimacing', /\b(winces?|grimaces?|cringes?)\b/],
  ['smirking', /\b(smirks?|smirking)\b/],
  ['smug', /\b(preens?|looks? pleased with|sits? back, satisfied)\b/],
  ['flirty', /\b(winks? at|flutters?|bats? (his|her|their) eyelashes)\b/],
  ['happy', /\b(smiles?|smiling|grins?|grinning|beams?|beaming|brightens?|lights? up)\b/],
  ['surprised', /\b(blinks?|jumps? (back|out of)|raises? (his|her|their|both) eyebrows|does a double.take)\b/],
  ['skeptical', /\b(raises? an eyebrow|narrows? (his|her|their) eyes|squints? at|eyes? (him|her|them|it) )\b/],
  ['stern', /\b(stares? (at|down)|fixes? (him|her|them) with|folds? (his|her|their) arms|arms folded|crosses? (his|her|their) arms)\b/],
  ['annoyed', /\b(rolls? (his|her|their) eyes|huffs?|tuts?|drums? (his|her|their) fingers|pinches? the bridge)\b/],
  ['tired', /\b(sighs?|yawns?|rubs? (his|her|their) (face|eyes|temples)|slumps?|sags?|exhales?)\b/],
  ['sad', /\b(looks? (down|away) sadly|sniffs?|droops?|hangs? (his|her|their) head|deflates?)\b/],
  ['thinking', /\b(ponders?|considers?|frowns? in thought|strokes? (his|her|their) chin|thinks?)\b/],
  ['confused', /\b(frowns?|scratch(es)? (his|her|their) head|looks? (lost|puzzled|confused))\b/],
  ['determined', /\b(squares? (his|her|their) shoulders|sets? (his|her|their) jaw|steels? (himself|herself|themselves))\b/],
  ['bored', /\b(stares? at nothing|examines? (his|her|their) nails|checks? (his|her|their) (watch|nails))\b/],
];
export function moodOfLine(line) {
  const t = String(line || '').toLowerCase();
  for (const [mood, re] of MOODS_OF) if (re.test(t)) return mood;
  return null;
}
export const LINE_MOODS = MOODS_OF.map(([m]) => m);

// The face a spoken line is said with, or null: only what the line's own shape says. Shouted ("GET OUT!",
// "Out!!") is angry; a line that ends "?!" or "!?" is surprised. A word or two in capitals for stress isn't
// a shout, so it takes three capitalised words, or a whole short line in capitals.
export function moodOfSpeech(text) {
  const t = String(text || '').trim();
  if (!t) return null;
  if (/[?]!|![?]/.test(t)) return 'surprised';
  const words = t.match(/[A-Za-z']+/g) || [], caps = words.filter((w) => w.length > 1 && w === w.toUpperCase());
  if (/!!/.test(t) || (caps.length >= 3) || (words.length && words.length <= 3 && caps.length === words.length && /!/.test(t))) return 'angry';
  return null;
}
