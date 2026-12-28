// What goes with what, close up (docs/proposals/hd-figure.md "Clothes that go together").
//
// An NPC's words name some of what they wear, and the rest rolls off their id a piece at a time (gl/room-people.js
// lookOf). Each roll was made without the others, so an office worker had knee pads and plaid trousers under a plaid
// blazer, and a man in a new grey suit had plaid shorts. `outfitOf` takes the whole rolled outfit and puts right what
// doesn't go: no two patterns, no shorts or tool gear with a tailored top, gear that suits the work, colours that
// sit together.
//
// Anything the look names (`named`) is never touched: when a named piece and a rolled one clash, the rolled one gives.
// A settled look (an authored flags.figure without `text`, a player) doesn't come here at all.
//
// `wears` is the one thing the drawing can't know, the kind of work somebody dresses for. The server reads it off
// their trade and then their words (figure-text.js npcFigure sends it with the figure). Pure, no DOM.

// ── The tops (figure.js FIGURE_CUTS), by how dressed up they are ────────────────────────────────────
// a jacket with lapels, and what's worn as one
export const FORMAL = new Set(['suit', 'blazer', 'sportcoat']);
// neat, or somebody's uniform: long trousers or a proper skirt, and nothing strapped on
export const SMART = new Set([...FORMAL, 'vest', 'oxford', 'overcoat', 'peacoat', 'mac', 'labcoat', 'uniform', 'stabvest', 'cardigan', 'turtleneck']);
export const GOWNS = new Set(['dress', 'shift', 'maxi', 'knitdress', 'gown', 'robe', 'cassock', 'smock', 'slip', 'stagerobe']);
// worn against the cold, so never over bare legs
const OUTER = new Set(['coat', 'overcoat', 'peacoat', 'mac', 'trench', 'duster', 'parka', 'gilet']);
// a belt round the outside of these is a belt over a jacket
const NO_BELT = new Set([...FORMAL, ...GOWNS, 'cardigan', 'labcoat', 'gilet', 'poncho', 'vest']);
const LIGHT = new Set(['tee', 'tank', 'crop', 'shortsleeve', 'oversized', 'scoop', 'plunge', 'wrap', 'longsleeve', 'raglan', 'jersey', 'hoodie']);

export const BARE = new Set(['shorts', 'cutoffs', 'bermudas', 'capris']);
export const SKIRTS = new Set(['mini', 'pencil', 'aline', 'midi', 'longskirt']);
// cloth with a pattern of its own: one to an outfit
export const LOUD = new Set(['plaid', 'camo', 'rag']);

// ── What somebody dresses for ───────────────────────────────────────────────────────────────────────
// tools: on their knees with a pouch. guard: a belt and what hangs off it. rough: whatever they've got, all of it.
// service: on their feet serving somebody. desk: none of the above.
export const WEARS = ['tools', 'guard', 'rough', 'service', 'desk'];
const WORK = {
  mechanic: 'tools', industrial: 'tools', dock: 'tools', fire: 'tools', police: 'guard', security: 'guard',
  bartender: 'service', server: 'service', barista: 'service', cook: 'service', shop: 'service', retail: 'service', cleaner: 'service', driver: 'service', pilot: 'service',
  office: 'desk', clergy: 'desk', medic: 'desk', lab: 'desk',
};
export const wearsOfWork = (trade) => WORK[trade] || null;
export const WEARS_TRADES = Object.keys(WORK);
// Somebody without a trade is what their name and words call them; the first that matches.
const WORDS = [
  [/\b(?:scaveng(?:er|ers|ing)|smuggler|drifter|raider|trapper|poacher|outlander|wastelander|vagrant|beggar|ragpicker|wretch|gun-?hand|bandit|lives rough|sleeps rough|out in the wastes?)\b/, 'rough'],
  [/\b(?:guard|soldier|trooper|mercenary|bouncer|enforcer|sentry|militia(?:man|woman)?|(?:detention|patrol|security) officer|marine|gunner)\b/, 'guard'],
  [/\b(?:welder|mechanic|fitter|plumber|electrician|engineer|labou?rer|foreman|forewoman|miner|docker|stevedore|shipwright|carpenter|roofer|rigger|smelter|lineman|linewoman|scaffolder|blacksmith|smith|deckhand|salvager)\b/, 'tools'],
  [/\b(?:clerk|accountant|lawyer|solicitor|banker|broker|secretary|receptionist|archivist|librarian|teacher|professor|administrator|manager|executive|president|official|diplomat|consul|journalist|registrar|auditor|adjuster|underwriter|doctor|priest|deacon|curator|tailor|host|concierge)\b/, 'desk'],
  [/\b(?:bar(?:man|maid|tender)|wait(?:er|ress)|cook|chef|baker|shopkeeper|vendor|hawker|cleaner|nurse|barber|hairdresser|porter|steward)\b/, 'service'],
];
export function wearsOfWords(text = '') {
  // "forearms like a dockhand" says nothing of the work
  const s = String(text || '').toLowerCase().replace(/\blike an? (?:\w+[- ]){0,2}\w+/g, ' ');
  for (const [re, w] of WORDS) if (re.test(s)) return w;
  return null;
}

// ── Colour ──────────────────────────────────────────────────────────────────────────────────────────
// 0..255 sRGB in, { h: 0..360, c: 0..255 (how much colour), l: 0..1 }
function tone([r, g, b]) {
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), c = hi - lo;
  const h = !c ? 0 : hi === r ? ((g - b) / c) * 60 : hi === g ? 120 + ((b - r) / c) * 60 : 240 + ((r - g) / c) * 60;
  return { h: (h + 360) % 360, c, l: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 };
}
// greys, browns and khakis, olive drab, navy and denim go with anything
export function quiet(rgb) {
  const { h, c, l } = tone(rgb);
  if (c <= 22) return true;
  if (h >= 15 && h <= 95) return c < 62;
  return h >= 200 && h <= 242 && l < 0.45 && c < 70;
}
export function clash(a, b) {
  if (quiet(a) || quiet(b)) return false;
  const d = Math.abs(tone(a).h - tone(b).h);
  return Math.min(d, 360 - d) > 32;
}
const far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
const DARKS = [[44, 46, 52], [34, 34, 38], [36, 44, 66], [96, 98, 104], [112, 98, 74]];
const EASY = [[34, 34, 38], [46, 62, 96], [96, 98, 104], [98, 70, 48], [70, 72, 60]];
const TOPS = [[52, 54, 58], [84, 92, 100], [36, 44, 70], [104, 88, 66], [150, 146, 134]];
const OFFICE_SHIRTS = [[214, 212, 204], [170, 182, 196], [196, 190, 174], [150, 160, 170]];
const LEATHERS = [[26, 24, 24], [70, 46, 30]];
const at = (list, r) => list[Math.min(list.length - 1, Math.floor(r * list.length))];

/**
 * The rolled outfit `o` with what doesn't go together put right. `o` is { cut, bottoms, hat, scarf, boots, top, legs,
 * shoes, shirt (0..255 rgb), fabric_top, fabric_legs, fabric_shoes (figure.js FIG_FABRIC names), gear }.
 * `named(key)` says whether their look names that piece. `R(slot)` is the person's own rand: slots 176 to 179 are this file's.
 * `carries` is the gear their look names ({ gloves: 'full' }), which goes on over what's settled here.
 * `occasion` is what they're dressed for ('sleep', 'home', 'bath', 'swim', 'out' or nothing).
 */
export function outfitOf(R, o, { named = () => false, carries = null, wears = null, female = false, age = 0, occasion = '' } = {}) {
  const out = { ...o, gear: { ...(o.gear || {}) } }, cut = o.cut || '', formal = FORMAL.has(cut), smart = SMART.has(cut), gown = GOWNS.has(cut);
  const set = (k, v) => { if (!named(k)) out[k] = v; };
  // ── below the waist
  const b = out.bottoms || '';
  if (BARE.has(b)) {
    if (smart || gown || OUTER.has(cut) || cut === 'coverall' || ['tools', 'guard', 'desk'].includes(wears)) set('bottoms', '');
    // (nor under any jacket on somebody serving, or past fifty: a barman of seventy had them on under his bar jacket)
    else if (!LIGHT.has(cut) && (wears === 'service' || age > 0.5)) set('bottoms', '');
    else if (b === 'capris' && !female) set('bottoms', '');
    else if (b === 'cutoffs' && age > 0.5) set('bottoms', female ? 'capris' : '');
  } else if (SKIRTS.has(b)) {
    if (['tools', 'guard'].includes(wears)) set('bottoms', '');
    else if (b === 'mini' && (age > 0.5 || wears === 'desk' || smart)) set('bottoms', age > 0.5 ? 'midi' : 'pencil');
    else if (b === 'longskirt' && formal) set('bottoms', 'aline');
  }
  const skirt = SKIRTS.has(out.bottoms), bare = skirt || BARE.has(out.bottoms) || gown;
  // ── cloth: a tailored thing is never patched, camouflage or rubber, and there's one pattern to an outfit
  const plainTop = cut === 'overcoat' || cut === 'peacoat' ? 'knit' : cut === 'coat' || cut === 'mac' ? 'canvas' : 'plain';
  if ((smart || gown || wears === 'desk') && ['rag', 'camo', 'rubber'].includes(out.fabric_top)) set('fabric_top', plainTop);
  if (out.fabric_top === 'rag' && wears !== 'rough') set('fabric_top', plainTop);
  if (out.fabric_top === 'plaid' && wears === 'desk' && !formal) set('fabric_top', 'plain');
  const neat = formal || cut === 'overcoat' || cut === 'uniform' || cut === 'stabvest' || (smart && wears === 'desk');
  if (cut === 'coverall') set('fabric_legs', out.fabric_top); // one garment, top to toe
  else if (cut === 'suit') set('fabric_legs', LOUD.has(out.fabric_top) ? 'plain' : out.fabric_top);
  else if (neat) { if (out.fabric_legs !== 'cord') set('fabric_legs', 'plain'); }
  else if (smart && !['denim', 'cord', 'plain'].includes(out.fabric_legs)) set('fabric_legs', at(['plain', 'cord', 'denim'], R(176)));
  else if (skirt && !['denim', 'cord', 'plain', 'plaid', 'knit', 'leather'].includes(out.fabric_legs)) set('fabric_legs', at(['plain', 'denim', 'cord'], R(176)));
  else if (['rag', 'rubber'].includes(out.fabric_legs) && wears !== 'rough') set('fabric_legs', 'canvas');
  if (cut !== 'coverall' && LOUD.has(out.fabric_top) && LOUD.has(out.fabric_legs)) {
    if (!named('fabric_legs')) out.fabric_legs = at(['denim', 'canvas', 'plain'], R(176));
    else set('fabric_top', plainTop);
  }
  // ── colour: a suit's trousers are its jacket's, and two strong colours are never next to each other
  if (cut === 'coverall') set('legs', out.top);
  else if (cut === 'suit') set('legs', LOUD.has(out.fabric_top) ? out.top.map((v) => Math.round(v * 0.6)) : out.top);
  else if (neat && (!quiet(out.legs) || far(out.legs, out.top) < 40)) set('legs', at(DARKS.filter((c) => far(c, out.top) >= 40), R(177)));
  else if (clash(out.top, out.legs)) {
    if (!named('legs')) out.legs = at(EASY, R(177));
    else set('top', at(TOPS, R(179)));
  }
  if (out.fabric_legs === 'denim' && !quiet(out.legs) && !named('fabric_legs')) out.fabric_legs = 'canvas';
  if ((formal || cut === 'vest') && (!quiet(out.shirt) || tone(out.shirt).l < 0.5)) set('shirt', at(OFFICE_SHIRTS, R(178)));
  else if (clash(out.top, out.shirt)) set('shirt', OFFICE_SHIRTS[2]);
  // ── the shoes: a pair of proper ones with a suit, and leather with anything neat
  const heavy = ['tools', 'guard', 'rough'].includes(wears);
  if ((formal || neat || (wears === 'desk' && !LIGHT.has(cut))) && !gown && !heavy && !out.boots) set('boots', 'dress');
  if (out.boots === 'dress' || neat) {
    set('fabric_shoes', 'leather');
    if (!LEATHERS.some((c) => far(c, out.shoes) < 12)) set('shoes', tone(out.legs).h > 14 && tone(out.legs).h < 60 && tone(out.legs).c > 20 ? LEATHERS[1] : LEATHERS[0]);
  }
  // ── on the head and round the neck
  const h = out.hat;
  if (h && ((h === 'hardhat' && wears !== 'tools' && !['coverall', 'workvest'].includes(cut)) || gown || (formal && !['fedora', 'flatcap'].includes(h))
    || (h === 'bucket' && (smart || wears === 'desk')) || (h === 'cap' && (smart || wears === 'desk')) || (h === 'beanie' && (smart || wears === 'desk') && !OUTER.has(cut)))) set('hat', '');
  if (out.scarf && ((out.scarf !== 'scarf' && (smart || gown || wears === 'desk') && !OUTER.has(cut)) || (['chunky', 'snood'].includes(out.scarf) && LIGHT.has(cut) && cut !== 'hoodie'))) set('scarf', '');
  // ── what's strapped on. Without a trade that calls for it, a few still carry something over ordinary clothes.
  if (!named('gear') || carries) {
    const G = out.gear, strapped = !smart && !gown, indoors = ['sleep', 'home', 'bath', 'swim'].includes(occasion);
    const may = { tools: [1, 1, 1, 1], guard: [1, 1, 0, 1], rough: [1, 1, 1, 1], service: [0, 0, 0, 0], desk: [0, 0, 0, 0] }[wears] || [R(19) < 0.14, R(20) < 0.22, R(21) < 0.06, OUTER.has(cut) || ['jacket', 'bomber', 'cropjacket'].includes(cut) ? R(22) < 0.3 : R(22) < 0.08];
    G.strap = !!(G.strap && strapped && may[0] && !indoors);
    G.pouch = !!(G.pouch && strapped && may[1] && !indoors);
    G.pads = !!(G.pads && strapped && !bare && may[2] && !indoors);
    // a tailored coat takes a whole glove, or none
    G.gloves = !G.gloves || indoors || gown || !may[3] ? false : smart ? (OUTER.has(cut) ? 'full' : false) : G.gloves;
    if (NO_BELT.has(cut) || ['sleep', 'bath', 'swim'].includes(occasion)) { G.belt = false; if (!wears || !heavy) G.pouch = false; }
    Object.assign(G, carries);
  }
  return out;
}

/** Why an outfit is wrong, as a word or two each, or nothing: what the gate reads everybody by (scripts/shapes/variety.mjs). */
export function outfitFaults(o, { wears = null, age = 0 } = {}) {
  const f = [], formal = FORMAL.has(o.cut), smart = SMART.has(o.cut), G = o.gear || {};
  if (o.cut !== 'coverall' && LOUD.has(o.fabric_top) && LOUD.has(o.fabric_legs)) f.push(`${o.fabric_top} on ${o.fabric_legs}`);
  if (smart && BARE.has(o.bottoms)) f.push(`${o.bottoms} under a ${o.cut}`);
  if (BARE.has(o.bottoms) && (o.cut === 'coverall' || (!LIGHT.has(o.cut) && (wears === 'service' || age > 0.5)))) f.push(`${o.bottoms} under a ${o.cut} on ${wears || 'somebody'} aged ${age}`);
  if (smart && (G.pads || G.strap || G.pouch)) f.push(`tool gear on a ${o.cut}`);
  if ((SKIRTS.has(o.bottoms) || BARE.has(o.bottoms) || GOWNS.has(o.cut)) && G.pads) f.push('knee pads on bare legs');
  if (formal && G.belt) f.push('a belt over a jacket');
  if (formal && o.hat && !['fedora', 'flatcap'].includes(o.hat)) f.push(`a ${o.hat} with a ${o.cut}`);
  if (o.hat === 'hardhat' && wears !== 'tools' && !['coverall', 'workvest'].includes(o.cut)) f.push('a hard hat off site');
  if (['desk', 'service'].includes(wears) && G.pads) f.push(`knee pads on ${wears}`);
  if (o.top && o.legs && clash(o.top, o.legs)) f.push('colours that clash');
  return f;
}
