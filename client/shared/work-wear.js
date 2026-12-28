// What people wear to work (docs/npc-clothing.md "Work clothes").
//
// `flags.clothing_layers` is what somebody wears on their own time. On shift they change into the clothes of
// their trade, so a copper reads as a copper and a barman as a barman. The trade is `flags.trade` (a key of
// WORK_WEAR); a dancer (`flags.stripper`) is a dancer without one. The work outfit is, first to last:
//   - `flags.work_layers`, written for that person;
//   - their own layers, when those already read as the job (an apron, hi-vis, a uniform, the trade's `looks`):
//     most people were written in their work clothes, and those words are better than the table's;
//   - a WORK_WEAR variant picked off the id, over the person's own underwear.
// Off shift, somebody whose own layers were the work clothes takes the work pieces off (WORK_PIECE) and, if
// that leaves no top or no legs, wears a plain one off the id (OFF_TOPS, OFF_LEGS).
//
// When someone's dressed for work is the server's call (server/engine/ai-behaviour.js isNpcDressedForWork):
// a trade with `change: 'home'` puts the uniform on before the walk in and wears it home; `change: 'work'`
// (dancers, players, chefs) changes at the post. The server hands that in through setWorkWear. Until it
// does (the gates, the Room Lab), nobody is at work and nothing changes.
//
// Nothing is stored. `wornLayers` returns the same array back while nothing changes, so the figure's cache
// (figure-text.js npcFigure) keys off it. Examine, the figure, the Room Stage and the strip club all read it.
import { pdRgb } from './pd-colours.js';

let duty = null; // (npc, change) => bool
let employed = null; // (npc) => bool: has a shift at all
export function setWorkWear({ onDuty, hasJob } = {}) { duty = onDuty || null; employed = hasJob || null; }

const UNDER = /\b(?:bra|bralette|panties|knickers|briefs|boxers?|underwear|underthings|smalls|y-fronts|thong|g-string|long johns|undershirt)\b/i;
// a piece that's the job: it comes off when the shift's done
// (the job's own words too: a croupier's jacket, a works coat, a crest on the pocket)
export const WORK_PIECE = new RegExp('\\b(?:' + [
  'apron', 'tabard', 'hi-?vis', 'smock', 'uniform', 'fatigues', 'overalls?', 'coveralls?', 'boiler ?suit', 'scrubs', 'lab ?coat', "chef'?s",
  'tac-?vest', 'stab vest', 'plate carrier', 'duty belt', 'holster', 'badge', 'lanyard', 'earpiece', 'name ?tag', 'bar towel', 'hard ?hat',
  'safety helmet', 'turnout', 'epaulettes?', 'stencil(?:l)?ed', 'house (?:halter|blazer|apron|dress|colours)', "guard'?s blazer", 'security',
  "croupier'?s", "butcher'?s", "cook'?s", 'welding', "smelter'?s", 'works(?:-green)? (?:coat|jacket)', 'work (?:coat|jacket|vest|shirt)', 'site coat',
  'shop coat', 'warehouse coat', "stock-keeper'?s", 'depot', 'freezer (?:jacket|coat|suit)', 'dispensing coat', 'kiosk polo', 'station fleece',
  'service shirt', "instructor'?s", "pilot'?s", "volunteer'?s", "archivist'?s", 'store tabard', 'branded', 'logo', 'crest', 'municipal',
  'civil-service', "harbou?rmaster'?s", "yardmaster'?s", "foreman'?s", 'concierge', "porter'?s", 'estate (?:jacket|tunic)', 'bar[- ]jacket',
  'press waistcoat', 'trading-floor', 'consular', 'court robes', 'ceremonial', 'surgical', 'clinic coat', 'medical coat', 'marina fleece',
  'pest-control', "forwarder'?s", "quartermaster'?s", "contractor'?s", 'gatehouse jacket', 'network pin', 'all-access', 'insulated', 'arc-rated',
  'concealment', 'cassock', 'vestments?', 'clerical',
].join('|') + ')\\b', 'i');
const TOP = /\b(?:shirt|t-?shirt|tee|tank|singlet|vest top|cami(?:sole)?|blouse|top|polo|henley|dress|tunic|sweater|jumper|hoodie|cardigan|jacket|coat|thermal|fleece)\b/i;
const LEGS = /\b(?:trousers|pants|slacks|jeans|chinos|khakis|cargos?|leggings|joggers|sweatpants|shorts|skirt|kilt|dungarees|cords)\b/i;

function hashOf(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16; return h >>> 0; }

const v = (layers, figure = null) => ({ layers, figure });
const NAVY = [30, 38, 72], BLACK = [24, 24, 28], WHITE = [232, 232, 228];

// Each trade: when they change, what in their own clothes already says the job, and outfits by sex, outermost
// first, without underwear (the person's own goes under). `figure` keys go over what the words give, for a look
// the words can't carry (a cap's colour, a cut asked for by name).
export const WORK_WEAR = {
  police: { change: 'home', looks: /\bpolice\b|\bpatrol\b|\bbadge\b|\bduty belt\b|\btac-?vest\b|\bstab vest\b/i,
    male: [
      v(['a black stab vest with POLICE across it in purple', 'a deep purple uniform shirt with the force number on the shoulder', 'a duty belt with a baton, cuffs and a radio', 'black uniform trousers and black boots', 'a black peaked cap with a purple band'], { cut: 'stabvest', top: pdRgb('black'), shirt: pdRgb('purple'), legs: pdRgb('black'), hat: 'cap', hat_col: pdRgb('black'), shoes: BLACK }),
      v(['a black patrol jacket with POLICE across the back in reflective purple', 'a deep purple uniform shirt', 'a duty belt', 'black uniform trousers with a purple stripe and black boots'], { cut: 'uniform', top: pdRgb('black'), legs: pdRgb('black'), shirt: pdRgb('purple'), shoes: BLACK }),
    ],
    female: [
      v(['a black stab vest with POLICE across it in purple', 'a deep purple uniform shirt with the force number on the shoulder', 'a duty belt with a baton, cuffs and a radio', 'black uniform trousers and black boots', 'a black peaked cap with a purple band'], { cut: 'stabvest', top: pdRgb('black'), shirt: pdRgb('purple'), legs: pdRgb('black'), hat: 'cap', hat_col: pdRgb('black'), shoes: BLACK }),
      v(['a black patrol jacket with POLICE across the back in reflective purple', 'a deep purple uniform shirt', 'a duty belt', 'black uniform trousers with a purple stripe and black boots'], { cut: 'uniform', top: pdRgb('black'), legs: pdRgb('black'), shirt: pdRgb('purple'), shoes: BLACK }),
    ],
  },
  security: { change: 'home', looks: /\bsecurity\b|\bearpiece\b|\bguard'?s\b|\bbomber\b|\bhouse blazer\b|\bfatigues\b|\bplate carrier\b/i,
    male: [
      v(['a black bomber jacket with SECURITY across the back', 'a coiled earpiece', 'a black polo shirt', 'black cargo trousers and black boots'], { cut: 'bomber', top: BLACK, legs: BLACK, shoes: BLACK }),
      v(['a grey guard\'s blazer with a company badge on the pocket', 'a white shirt and a black clip-on tie', 'grey trousers and black shoes'], { cut: 'blazer', top: [96, 98, 104], legs: [96, 98, 104] }),
    ],
    female: [
      v(['a black bomber jacket with SECURITY across the back', 'a coiled earpiece', 'a black polo shirt', 'black cargo trousers and black boots'], { cut: 'bomber', top: BLACK, legs: BLACK, shoes: BLACK }),
      v(['a grey guard\'s blazer with a company badge on the pocket', 'a white blouse', 'grey trousers and black shoes'], { cut: 'blazer', top: [96, 98, 104], legs: [96, 98, 104] }),
    ],
  },
  fire: { change: 'home', looks: /\bturnout\b|\bfire(?:fighter|man)\b|\bfire station\b/i,
    male: [v(['a navy fire service T-shirt with the station number on the chest', 'navy work trousers with reflective bands at the shin and black boots'], { cut: 'tee', top: NAVY, legs: NAVY, boots: 'steeltoe' })],
    female: [v(['a navy fire service T-shirt with the station number on the chest', 'navy work trousers with reflective bands at the shin and black boots'], { cut: 'tee', top: NAVY, legs: NAVY, boots: 'steeltoe' })],
  },
  medic: { change: 'home', looks: /\bscrubs?\b|\blab ?coat\b|\bmedical coat\b|\bclinic coat\b|\bsurgical\b|\bstethoscope\b/i,
    male: [
      v(['a white lab coat with a pen torch in the pocket', 'a stethoscope round the neck', 'a blue scrub tunic', 'blue scrub trousers and white clogs'], { cut: 'labcoat', legs: [60, 110, 150] }),
      v(['a teal scrub tunic with a hospital badge clipped to it', 'teal scrub trousers and white clogs'], { cut: 'tunic', top: [30, 112, 116], legs: [30, 112, 116] }),
    ],
    female: [
      v(['a white lab coat with a pen torch in the pocket', 'a stethoscope round the neck', 'a blue scrub tunic', 'blue scrub trousers and white clogs'], { cut: 'labcoat', legs: [60, 110, 150] }),
      v(['a teal scrub tunic with a hospital badge clipped to it', 'teal scrub trousers and white clogs'], { cut: 'tunic', top: [30, 112, 116], legs: [30, 112, 116] }),
    ],
  },
  lab: { change: 'work', looks: /\blab ?coat\b|\bsafety goggles\b/i,
    male: [v(['a white lab coat with a dosimeter badge', 'safety goggles pushed up on the head', 'a grey shirt', 'dark trousers'], { cut: 'labcoat' })],
    female: [v(['a white lab coat with a dosimeter badge', 'safety goggles pushed up on the head', 'a grey blouse', 'dark trousers'], { cut: 'labcoat' })],
  },
  bartender: { change: 'home', looks: /\bbar[- ]?(?:apron|towel|jacket)\b|\bwaistcoat\b|\bapron\b|\bhouse halter\b|\bbodysuit\b/i,
    male: [
      v(['a black waistcoat over a white shirt, sleeves rolled', 'a bar towel over one shoulder', 'black trousers and black shoes'], { cut: 'vest', top: BLACK, legs: BLACK }),
      v(['a black shirt with the sleeves rolled to the elbow', 'a black waist apron with a bottle opener on a string', 'black jeans'], { cut: 'rolled', top: BLACK, apron: 'waist', legs: BLACK }),
    ],
    female: [
      v(['a black waistcoat over a white shirt, sleeves rolled', 'a bar towel over one shoulder', 'black trousers and black shoes'], { cut: 'vest', top: BLACK, legs: BLACK }),
      v(['a fitted black tank top', 'a black waist apron with a bottle opener on a string', 'black jeans'], { cut: 'tank', top: BLACK, apron: 'waist', legs: BLACK }),
    ],
  },
  server: { change: 'home', looks: /\bapron\b|\bwaistcoat\b/i,
    male: [v(['a white shirt with a name tag', 'a long black waist apron', 'black trousers and black shoes'], { cut: 'oxford', top: WHITE, apron: 'waist', legs: BLACK })],
    female: [v(['a white blouse with a name tag', 'a long black waist apron', 'a black skirt and black shoes'], { cut: 'oxford', top: WHITE, apron: 'waist', legs: BLACK })],
  },
  barista: { change: 'home', looks: /\bapron\b/i,
    male: [v(['a brown canvas bib apron', 'a grey T-shirt', 'dark jeans'], { cut: 'tee', top: [118, 120, 124], apron: 'bib' })],
    female: [v(['a brown canvas bib apron', 'a striped long-sleeved top', 'dark jeans'], { cut: 'longsleeve', apron: 'bib' })],
  },
  cook: { change: 'work', looks: /\bchef'?s\b|\bapron\b|\bwhites\b/i,
    male: [
      v(['a white double-breasted chef\'s jacket', 'a black bandana', 'black and white checked trousers and black clogs'], { cut: 'jacket', top: WHITE, scarf: 'bandana' }),
      v(['a white chef\'s jacket with the sleeves pushed up', 'a striped bib apron', 'black trousers and black clogs'], { cut: 'jacket', top: WHITE, apron: 'bib', legs: BLACK }),
    ],
    female: [
      v(['a white double-breasted chef\'s jacket', 'a black bandana', 'black and white checked trousers and black clogs'], { cut: 'jacket', top: WHITE, scarf: 'bandana' }),
      v(['a white chef\'s jacket with the sleeves pushed up', 'a striped bib apron', 'black trousers and black clogs'], { cut: 'jacket', top: WHITE, apron: 'bib', legs: BLACK }),
    ],
  },
  // an independent shop: an apron behind the counter, and whatever they came in under it
  shop: { change: 'home', looks: /\bapron\b|\btabard\b|\bname ?(?:tag|badge)\b|\bsmock\b|\bshop coat\b|\bwaistcoat\b|\btape measure\b/i,
    male: [
      v(['a canvas bib apron', 'a checked shirt with the sleeves rolled', 'dark trousers'], { cut: 'rolled', apron: 'bib' }),
      v(['a brown shop coat with a pencil in the pocket', 'a grey jumper', 'dark trousers'], { cut: 'labcoat', top: [98, 66, 42] }),
    ],
    female: [
      v(['a canvas bib apron', 'a checked shirt with the sleeves rolled', 'dark trousers'], { cut: 'rolled', apron: 'bib' }),
      v(['a navy tabard apron with deep pockets', 'a striped long-sleeved top', 'dark trousers'], { cut: 'longsleeve', apron: 'bib' }),
    ],
  },
  // a chain store, a kiosk, a forecourt: the company's tabard and a name badge
  retail: { change: 'home', looks: /\btabard\b|\bname ?(?:tag|badge)\b|\bpolo\b|\bfleece\b|\bbranded\b|\blogo\b/i,
    male: [v(['an orange store tabard with a name badge', 'a grey sweatshirt', 'black trousers'], { cut: 'workvest', top: [214, 108, 32], legs: BLACK })],
    female: [v(['an orange store tabard with a name badge', 'a grey sweatshirt', 'black trousers'], { cut: 'workvest', top: [214, 108, 32], legs: BLACK })],
  },
  mechanic: { change: 'home', looks: /\bcoveralls?\b|\boveralls\b|\bboiler ?suit\b|\bjump ?suit\b|\boil(?:-stained|y)\b/i,
    male: [
      v(['navy coveralls black with oil at the knees, a name stitched on the chest', 'a grey T-shirt', 'steel-toed boots'], { cut: 'coverall', top: NAVY, legs: NAVY, boots: 'steeltoe' }),
      v(['orange coveralls tied off at the waist by the sleeves', 'a black vest top', 'steel-toed boots'], { cut: 'tank', top: BLACK, legs: [214, 108, 32], boots: 'steeltoe' }),
    ],
    female: [
      v(['navy coveralls black with oil at the knees, a name stitched on the chest', 'a grey T-shirt', 'steel-toed boots'], { cut: 'coverall', top: NAVY, legs: NAVY, boots: 'steeltoe' }),
      v(['orange coveralls tied off at the waist by the sleeves', 'a black vest top', 'steel-toed boots'], { cut: 'tank', top: BLACK, legs: [214, 108, 32], boots: 'steeltoe' }),
    ],
  },
  // a works, a yard, a dock: subtle, but it's always the same subtle
  industrial: { change: 'home', looks: /\bhi-?vis\b|\bsteel-?(?:caps?|capped|toed?)\b|\bwork (?:trousers|coat|shirt|jacket)\b|\bhard ?hat\b|\bdonkey jacket\b|\bshop coat\b/i,
    male: [
      v(['a hi-vis vest over a thermal shirt', 'grey work trousers with knee pads and steel-toed boots'], { cut: 'workvest', boots: 'steeltoe' }),
      v(['a black donkey jacket with a hi-vis yoke', 'a checked work shirt', 'canvas work trousers and steel-toed boots', 'a white hard hat'], { cut: 'jacket', top: BLACK, hat: 'hardhat', hat_col: WHITE, boots: 'steeltoe' }),
      v(['a canvas work jacket with a hammer loop', 'a grey sweatshirt', 'canvas work trousers and steel-toed boots', 'a yellow hard hat'], { cut: 'jacket', fabric_top: 'canvas', hat: 'hardhat', hat_col: [222, 190, 50], boots: 'steeltoe' }),
    ],
    female: [
      v(['a hi-vis vest over a thermal shirt', 'grey work trousers with knee pads and steel-toed boots'], { cut: 'workvest', boots: 'steeltoe' }),
      v(['a canvas work jacket with a hammer loop', 'a grey sweatshirt', 'canvas work trousers and steel-toed boots', 'a yellow hard hat'], { cut: 'jacket', fabric_top: 'canvas', hat: 'hardhat', hat_col: [222, 190, 50], boots: 'steeltoe' }),
    ],
  },
  dock: { change: 'home', looks: /\bhi-?vis\b|\boilskin\b|\bwellies\b|\bwaders\b|\bsteel-?(?:caps?|toed?)\b/i,
    male: [v(['an orange hi-vis jacket', 'a navy wool watch cap', 'a fisherman\'s sweater', 'yellow oilskin bib trousers and rubber boots'], { cut: 'workvest', top: [214, 108, 32], hat: 'beanie', hat_col: NAVY, fabric_shoes: 'rubber' })],
    female: [v(['an orange hi-vis jacket', 'a navy wool watch cap', 'a fisherman\'s sweater', 'yellow oilskin bib trousers and rubber boots'], { cut: 'workvest', top: [214, 108, 32], hat: 'beanie', hat_col: NAVY, fabric_shoes: 'rubber' })],
  },
  driver: { change: 'home', looks: /\bhi-?vis\b|\bdriver'?s\b|\bcourier\b/i,
    male: [v(['a yellow hi-vis jacket with the depot\'s name on the back', 'a grey hoodie', 'black work trousers and boots'], { cut: 'workvest', legs: BLACK })],
    female: [v(['a yellow hi-vis jacket with the depot\'s name on the back', 'a grey hoodie', 'black work trousers and boots'], { cut: 'workvest', legs: BLACK })],
  },
  cleaner: { change: 'home', looks: /\btabard\b|\bcleaner'?s\b|\bjanitor'?s\b|\bmarigolds\b/i,
    male: [v(['a grey cleaner\'s tabard', 'yellow rubber gloves tucked in the pocket', 'a navy sweatshirt', 'grey joggers and trainers'], { cut: 'workvest', top: [118, 120, 124] })],
    female: [v(['a pale blue cleaner\'s tabard', 'yellow rubber gloves tucked in the pocket', 'a navy sweatshirt', 'grey joggers and trainers'], { cut: 'workvest', top: [140, 170, 200] })],
  },
  office: { change: 'home', looks: /\bsuit\b|\bthree-piece\b|\bblazer\b|\blanyard\b|\btie\b|\bwaistcoat\b|\bblouse\b|\bshirt\b.*\bironed\b/i,
    male: [
      v(['a charcoal suit', 'a white shirt and a blue tie', 'a lanyard with an ID card', 'black shoes'], { cut: 'suit', top: [52, 54, 58], legs: [52, 54, 58] }),
      v(['a navy blazer with a lanyard round the neck', 'a pale blue shirt, no tie', 'grey trousers and brown shoes'], { cut: 'blazer', top: NAVY, legs: [118, 120, 124] }),
      v(['a grey cardigan over a shirt and tie', 'a lanyard with an ID card', 'brown trousers and brown shoes'], { cut: 'cardigan', top: [118, 120, 124] }),
    ],
    female: [
      v(['a charcoal trouser suit', 'a cream blouse', 'a lanyard with an ID card', 'black court shoes'], { cut: 'suit', top: [52, 54, 58], legs: [52, 54, 58] }),
      v(['a navy blazer with a lanyard round the neck', 'a white blouse', 'a grey pencil skirt and black court shoes'], { cut: 'blazer', top: NAVY, legs: [118, 120, 124] }),
      v(['a long grey cardigan over a pressed blouse', 'a lanyard with an ID card', 'black trousers and flat shoes'], { cut: 'cardigan', top: [118, 120, 124] }),
    ],
  },
  pilot: { change: 'home', looks: /\bflight (?:suit|jacket)\b|\bpilot'?s\b|\bepaulettes?\b/i,
    male: [
      v(['a white short-sleeved pilot\'s shirt with gold epaulettes', 'a clip-on black tie', 'navy trousers and black shoes'], { cut: 'shortsleeve', top: WHITE, legs: NAVY }),
      v(['an olive flight suit with the zip half down', 'a black T-shirt', 'black boots'], { cut: 'coverall', top: [92, 98, 52], legs: [92, 98, 52] }),
    ],
    female: [
      v(['a white short-sleeved pilot\'s shirt with gold epaulettes', 'a clip-on black tie', 'navy trousers and black shoes'], { cut: 'shortsleeve', top: WHITE, legs: NAVY }),
      v(['an olive flight suit with the zip half down', 'a black T-shirt', 'black boots'], { cut: 'coverall', top: [92, 98, 52], legs: [92, 98, 52] }),
    ],
  },
  clergy: { change: 'home', looks: /\bcassock\b|\bvestments?\b|\brobes?\b|\bcollar\b|\bstole\b/i,
    male: [v(['a black cassock buttoned to the throat', 'a white clerical collar', 'black shoes'], { cut: 'cassock', top: BLACK })],
    female: [v(['a black cassock buttoned to the throat', 'a white clerical collar', 'black shoes'], { cut: 'cassock', top: BLACK })],
  },
  // the jersey is the club's: `flags.trade_team` names it, or it's a plain practice kit. Players change at the
  // ground, so this is only ever seen there.
  hockey: { change: 'work', looks: /\bsweater\b|\bjersey\b/i,
    male: [v(['a {team} game sweater with {name} and a number across the back', 'shin pads under hockey socks', 'skates'], { cut: 'hockey' })],
    female: [v(['a {team} game sweater with {name} and a number across the back', 'shin pads under hockey socks', 'skates'], { cut: 'hockey' })],
  },
  deadball: { change: 'work', looks: /\bjersey\b/i,
    male: [v(['a {team} jersey with {name} and a number across the back', 'a long-sleeved undershirt', 'white baseball trousers with a stripe, and spikes'], { cut: 'jersey' })],
    female: [v(['a {team} jersey with {name} and a number across the back', 'a long-sleeved undershirt', 'white baseball trousers with a stripe, and spikes'], { cut: 'jersey' })],
  },
  // A dancer arrives in her own clothes and changes at the club. Every set starts with a cover-up, so the first
  // tip takes something off that isn't the costume (plugins/strippers peels from the outside in), and ends with
  // the last thing to go, so these carry their own underwear. `figure` is the look in GLASS while she's on:
  // `cut` the cover-up as it's drawn, `under` the set it comes off to show (client/shared/undress.js undressKey).
  // The house uniform under the cover-up is a bikini (2026-12-18), a different one on every variant; the men's are briefs.
  // ⚠ A DANCER'S `flags.work_variant` IS AN INDEX INTO THIS LIST: add at the end, never reorder.
  dancer: { change: 'work',
    female: [
      v(['a short black satin robe', 'a black sequinned triangle bikini top', 'a black sequinned bikini thong'], { cut: 'stagerobe', under: 'bikini', top: BLACK, shirt: [40, 40, 48], shoes: BLACK, fabric_shoes: 'leather' }),
      v(['a red PVC trench coat', 'a red PVC bikini top with silver rings at the straps', 'red PVC bikini briefs with silver rings at the hips'], { cut: 'trench', under: 'bikini', top: [176, 18, 34], shirt: [200, 20, 36], shoes: [150, 14, 28], fabric_top: 'rubber', fabric_shoes: 'rubber' }),
      v(['a cropped silk kimono', 'a black latex bikini top', 'black latex bikini briefs'], { cut: 'stagerobe', under: 'bikini', top: BLACK, shirt: [30, 30, 34], shoes: BLACK, fabric_top: 'rubber', fabric_shoes: 'rubber' }),
      v(['a white feathered cape', 'a silver sequinned bikini top', 'a silver sequinned bikini G-string'], { cut: 'stagerobe', under: 'bikini', top: [200, 200, 215], shirt: [210, 212, 222], shoes: [200, 200, 215] }),
      v(['a fringed suede waistcoat', 'a gingham bikini top tied at the front', 'gingham bikini briefs tied at the hips'], { cut: 'vest', under: 'bikini', top: [222, 128, 160], shirt: [230, 150, 170], shoes: [98, 66, 42], fabric_shoes: 'leather' }),
      v(['a clear vinyl raincoat', 'a neon green bikini top with a lit seam', 'neon green bikini briefs with a lit seam'], { cut: 'mac', under: 'bikini', top: [120, 255, 120], shirt: [120, 255, 150], shoes: WHITE }),
      v(['a long black opera coat', 'a red satin bikini top printed with little black cherries', 'a red satin bikini thong printed to match'], { cut: 'overcoat', under: 'bikini', top: [160, 22, 30], shirt: [196, 20, 40], shoes: BLACK, fabric_shoes: 'leather' }),
      v(['a cropped leather jacket', 'a black fishnet bikini top', 'a black fishnet bikini thong'], { cut: 'cropjacket', under: 'bikini', top: BLACK, shirt: [24, 22, 26], shoes: BLACK, fabric_shoes: 'leather' }),
      v(['a gold lamé bomber', 'a gold lamé bandeau bikini top', 'gold lamé bikini briefs'], { cut: 'bomber', under: 'bikini', top: [220, 180, 60], shirt: [255, 210, 110], shoes: [200, 160, 50] }),
      v(['a long leather duster', 'a black leather bikini top on a harness', 'black leather bikini briefs'], { cut: 'duster', under: 'bikini', top: BLACK, shirt: [40, 30, 30], shoes: BLACK, fabric_top: 'leather', fabric_shoes: 'leather' }),
      v(['a silver puffer jacket', 'a holographic triangle bikini top', 'holographic high-cut bikini briefs'], { cut: 'parka', under: 'bikini', top: [176, 180, 186], shirt: [150, 220, 255], shoes: WHITE }),
      v(['a white faux-fur jacket', 'a white bikini top lit along every edge', 'a white bikini thong lit along its edges'], { cut: 'jacket', under: 'bikini', top: WHITE, shirt: [235, 240, 255], shoes: WHITE }),
      v(['a pink satin dressing gown', 'a pink lace bikini top', 'pink lace bikini briefs'], { cut: 'robe', under: 'bikini', top: [222, 128, 160], shirt: [255, 190, 205], shoes: [255, 200, 210] }),
      v(['a white PVC nurse\'s dress with a red cross on the hip', 'a white PVC bikini top with a red cross on one cup', 'a white PVC bikini thong'], { cut: 'dress', under: 'bikini', top: WHITE, shirt: [240, 240, 244], shoes: WHITE, fabric_top: 'rubber' }),
      v(['a toy police cap and a black PVC playsuit with BAD COP on the back', 'a black PVC bikini top with a toy badge pinned on', 'a black PVC bikini thong'], { cut: 'bodysuit', under: 'bikini', top: BLACK, shirt: [30, 34, 60], shoes: BLACK, hat: 'cap', hat_col: BLACK, fabric_top: 'rubber' }),
      v(['a teal silk kimono', 'a teal metallic bikini top', 'teal metallic high-waisted bikini briefs'], { cut: 'stagerobe', under: 'bikini', top: [30, 112, 116], shirt: [60, 200, 190], shoes: BLACK }),
      v(['a floor-length black gown slit to the hip', 'a black velvet bikini top with a gold clasp', 'a black velvet bikini thong'], { cut: 'gown', under: 'bikini', top: BLACK, shirt: [36, 28, 30], shoes: BLACK }),
      v(['a white cotton duster', 'a leopard-print bikini top', 'leopard-print bikini briefs'], { cut: 'duster', under: 'bikini', top: [226, 222, 212], shirt: [214, 160, 80], shoes: WHITE }),
      v(['a tearaway tuxedo jacket', 'a black sequinned bikini top under a white bow tie', 'black satin bikini briefs'], { cut: 'blazer', under: 'bikini', top: BLACK, shirt: [30, 30, 36], shoes: BLACK, fabric_shoes: 'leather' }),
      v(['a purple velvet robe', 'a purple sequinned bikini top', 'a purple sequinned bikini thong'], { cut: 'stagerobe', under: 'bikini', top: [96, 48, 120], shirt: [170, 110, 230], shoes: [96, 48, 120] }),
    ],
    male: [
      v(['a firefighter\'s turnout coat', 'yellow tearaway trousers on red braces', 'red briefs'], { cut: 'coat', under: 'boxers', top: [222, 190, 50], shirt: [168, 36, 34], shoes: BLACK }),
      v(['a toy police cap and a tearaway navy shirt', 'tearaway navy trousers', 'black briefs'], { cut: 'oxford', under: 'boxers', top: NAVY, shirt: [60, 90, 200], hat: 'cap', hat_col: NAVY, shoes: BLACK }),
      v(['a tearaway black tuxedo', 'a white bow tie and shirt cuffs', 'black satin briefs'], { cut: 'suit', under: 'boxers', top: BLACK, shirt: WHITE, shoes: BLACK }),
      v(['a gold sequinned bomber', 'gold lamé briefs'], { cut: 'bomber', under: 'boxers', top: [220, 180, 60], shirt: [255, 230, 150], shoes: [200, 160, 50] }),
      v(['a long leather duster', 'a black leather chest harness', 'black leather briefs'], { cut: 'duster', under: 'strapwrap', top: BLACK, shirt: [150, 14, 28], fabric_top: 'leather', shoes: BLACK }),
      v(['a suede waistcoat with a sheriff\'s star', 'tearaway leather chaps', 'a denim thong'], { cut: 'vest', under: 'boxers', top: [98, 66, 42], shirt: [52, 70, 110], fabric_top: 'leather', shoes: [98, 66, 42] }),
      v(['a tearaway white sailor suit', 'white briefs'], { cut: 'suit', under: 'boxers', top: WHITE, shirt: NAVY, shoes: WHITE }),
      v(['a clear vinyl jacket', 'neon orange briefs with a lit seam'], { cut: 'mac', under: 'boxers', top: [214, 108, 32], shirt: [255, 160, 60], shoes: WHITE }),
    ],
  },
};
export const TRADES = Object.keys(WORK_WEAR);

// What somebody off shift puts on when the work pieces come off and nothing's left over the top or the legs
const OFF_TOPS = {
  male: ['a grey hooded sweatshirt', 'a navy wool sweater', 'a plaid flannel shirt', 'a black zip-up jacket', 'a brown cord jacket', 'a faded green sweatshirt'],
  female: ['a grey hooded sweatshirt', 'an oatmeal knitted cardigan', 'a plaid flannel shirt', 'a black zip-up jacket', 'a navy wool sweater', 'a long camel coat'],
};
const OFF_LEGS = {
  male: ['dark jeans and trainers', 'grey joggers and trainers', 'brown cords and boots', 'black jeans and boots'],
  female: ['dark jeans and ankle boots', 'black leggings and trainers', 'grey joggers and trainers', 'a long denim skirt and boots'],
};
const UNDER_DEFAULT = { male: 'plain boxers', female: 'a plain bra and briefs' };

// The person's trade, or null
export function tradeOf(npc) {
  const fl = npc?.flags || {};
  if (fl.trade && WORK_WEAR[fl.trade]) return fl.trade;
  if (fl.stripper) return 'dancer';
  return null;
}
// When they put it on: 'home' before the walk in, 'work' at the post
export const changeOf = (npc) => WORK_WEAR[tradeOf(npc)]?.change || 'home';

// Same input, same array: per NPC, keyed on what the answer depends on
const cache = new WeakMap();
function memo(npc, key, make) {
  let c = cache.get(npc);
  if (!c) cache.set(npc, (c = {}));
  if (c[key]?.sig === make.sig) return c[key].v;
  const val = make();
  c[key] = { sig: make.sig, v: val };
  return val;
}

const sexOf = (npc) => (npc?.sex === 'female' ? 'female' : 'male');
const ownLayers = (npc) => (Array.isArray(npc?.flags?.clothing_layers) ? npc.flags.clothing_layers : null);
// Their own clothes already say the job: the words they were written in are the work clothes
const readsAsWork = (npc, trade, own) => !!own && trade !== 'dancer' && own.some((l) => WORK_PIECE.test(l) || WORK_WEAR[trade]?.looks?.test(l));

// The variant the table picks for them, the same one every shift
function variantOf(npc, trade) {
  const list = WORK_WEAR[trade]?.[sexOf(npc)] || WORK_WEAR[trade]?.male;
  if (!list?.length) return null;
  const fl = npc.flags || {};
  const i = Number.isInteger(fl.work_variant) ? fl.work_variant : hashOf(String(npc.id || npc.name || '')) % list.length;
  return list[((i % list.length) + list.length) % list.length];
}
const fill = (s, npc) => s.replace(/\{team\}/g, npc.flags?.trade_team || 'practice').replace(/\{name\}/g, String(npc.name || '').split(/\s+/).pop().toUpperCase());

// The work outfit, outermost first: written for them, their own when it's already work clothes, or the table's
export function workLayers(npc) {
  const trade = tradeOf(npc), fl = npc?.flags || {};
  if (Array.isArray(fl.work_layers) && fl.work_layers.length) return fl.work_layers;
  if (!trade) return null;
  const own = ownLayers(npc);
  if (readsAsWork(npc, trade, own)) return own;
  const vr = variantOf(npc, trade);
  if (!vr) return own;
  const make = () => {
    const layers = vr.layers.map((l) => fill(l, npc));
    if (trade === 'dancer') return layers;
    const under = own?.filter((l) => UNDER.test(l) && !TOP.test(l.replace(UNDER, ''))).slice(-1)[0] || UNDER_DEFAULT[sexOf(npc)];
    return [...layers, under];
  };
  make.sig = `${trade}|${vr.layers[0]}|${JSON.stringify(own)}|${npc.name}|${fl.trade_team || ''}`;
  return memo(npc, 'work', make);
}
// The figure keys the work outfit carries, or null (an authored work outfit's look is flags.figure_work)
export function workFigure(npc) {
  const fl = npc?.flags || {}, trade = tradeOf(npc);
  if (!trade || (Array.isArray(fl.work_layers) && fl.work_layers.length) || readsAsWork(npc, trade, ownLayers(npc))) return null;
  const fig = variantOf(npc, trade)?.figure || null;
  if (!fig || trade !== 'dancer') return fig;
  // a costume goes over a street look written for her coat: nothing of the coat's cloth, hat or scarf is left on
  let c = STAGE.get(fig);
  if (!c) STAGE.set(fig, (c = { fabric_top: 'plain', hat: false, scarf: false, bottoms: false, print: 'plain', ...fig }));
  return c;
}
const STAGE = new WeakMap();

// Their own time: if their own clothes were the work clothes, the work pieces come off
export function offDutyLayers(npc) {
  const own = ownLayers(npc), trade = tradeOf(npc);
  if (!own || !trade || trade === 'dancer' || !readsAsWork(npc, trade, own) || (Array.isArray(npc.flags?.work_layers) && npc.flags.work_layers.length)) return own;
  const looks = WORK_WEAR[trade]?.looks;
  const make = () => {
    const kept = own.filter((l) => UNDER.test(l) || !(WORK_PIECE.test(l) || looks?.test(l)));
    if (kept.length === own.length) return own;
    const sex = sexOf(npc), seed = hashOf(String(npc.id || npc.name || ''));
    // what's left goes over the top, then the legs, then the underwear, each topped up if it's missing
    const isUnder = (l) => UNDER.test(l) && !LEGS.test(l.replace(UNDER, '')), over = kept.filter((l) => !isUnder(l)), under = kept.filter(isUnder);
    const top = over.some((l) => TOP.test(l)) ? [] : [OFF_TOPS[sex][seed % OFF_TOPS[sex].length]];
    const legs = kept.some((l) => LEGS.test(l)) ? [] : [OFF_LEGS[sex][(seed >>> 8) % OFF_LEGS[sex].length]];
    return [...top, ...over, ...legs, ...(under.length ? under : [UNDER_DEFAULT[sex]])];
  };
  make.sig = JSON.stringify(own);
  return memo(npc, 'off', make);
}

// Are they in their work clothes now? The server's call; nobody is without it
export function dressedForWork(npc) {
  const trade = tradeOf(npc);
  if (!duty || (!trade && !(Array.isArray(npc?.flags?.work_layers) && npc.flags.work_layers.length))) return false;
  try { return !!duty(npc, changeOf(npc)); } catch { return false; }
}

// What they've got on now, before the weather (summer-wear.js) and the peel (plugins/strippers) have their say
export function wornLayers(npc) {
  if (!npc) return null;
  // no clock (a gate, the Room Lab): what they were written in
  if (!duty) return ownLayers(npc);
  if (dressedForWork(npc)) return workLayers(npc) || ownLayers(npc);
  // nobody without a shift takes their work clothes off: a detention officer with no post stays in uniform
  if (!employed || !employed(npc)) return ownLayers(npc);
  return offDutyLayers(npc);
}
