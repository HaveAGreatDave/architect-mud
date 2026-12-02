// client/shared/undress.js
//
// Taking clothes off one garment at a time, as the close-up figure draws it. An NPC's `flags.clothing_layers` is
// ordered outermost first, and `_clothingPeeled` counts how many are off (plugins/strippers, plugins/consort, the
// MIS `strip` verb); plugins/roomstage sends both on room_people as `undress: { layers, off }`.
//
// Each garment has a kind, read off its name, and each kind has its own clip in actor3d.js: a coat is shrugged off
// the shoulders, a shirt unbuttoned, a tee pulled over the head with the arms crossed, trousers pushed down and
// stepped out of one leg at a time. `release` is how far into the clip the garment leaves the body, and the Room
// Stage keeps drawing it on until then (room-stage.js undressing), so it comes off with the hands and not before.
//
// undressKey turns a figure key (gl/room-people.js lookOf) into the same person with those garments gone. Without
// the mature layer the floor is underwear: a bra and briefs stay on whatever the count says.

const KINDS = [
  ['hat', /\b(hat|cap|beanie|fedora|beret|hood|helmet|bandana|headscarf|tiara|crown|visor)\b/],
  ['scarf', /\b(scarf|shawl|stole|boa|necktie|tie|choker|collar)\b/],
  ['gloves', /\b(gloves?|gauntlets?|mittens?)\b/],
  ['belt', /\b(belt|sash|garter ?belt|holster|harness)\b/],
  ['shoes', /\b(shoes?|boots?|heels?|stilettos?|pumps|sneakers?|trainers?|sandals?|loafers?|slippers?|brogues?|oxfords?|flats|clogs?)\b/],
  ['hose', /\b(socks?|stockings?|tights|pantyhose|nylons|leggings|fishnets|hose|leg ?warmers?)\b/],
  ['bra', /\b(bra|brassiere|bralette|bikini top|pasties|bandeau|bustier|corset|basque|bodice)\b/],
  ['pants', /\b(panties|knickers|briefs|thong|g-?string|boxers|boy ?shorts|underpants|undies|bikini bottoms?|trunks|jockstrap|lingerie)\b/],
  ['dress', /\b(dress|gown|slip|frock|sundress|negligee|nightie|chemise|teddy|bodysuit|leotard|catsuit|jumpsuit|romper|overalls|coveralls?)\b/],
  ['skirt', /\b(skirt|miniskirt|kilt|sarong)\b/],
  ['bottoms', /\b(trousers|jeans|pants|slacks|shorts|chinos|joggers|sweatpants|cargos?|breeches)\b/],
  ['outer', /\b(coat|jacket|blazer|overcoat|trench|parka|anorak|duster|peacoat|cloak|cape|poncho|mac|raincoat|windbreaker|bomber|robe|kimono|gilet|waistcoat|vest jacket|lab coat)\b/],
  ['open', /\b(shirt|blouse|cardigan|button-?down|oxford shirt|flannel|overshirt)\b/],
  ['over', /\b(t-?shirt|tee|top|tank|vest|camisole|cami|sweater|jumper|hoodie|sweatshirt|pullover|turtleneck|crop ?top|halter|tube top|jersey|polo|tunic|singlet)\b/],
];
// What kind of garment a name is; 'other' for one the list doesn't know (a necklace, a mask), which gets the small
// clip and changes nothing on the figure.
export function garmentKind(name) {
  const s = String(name || '').toLowerCase();
  for (const [k, re] of KINDS) if (re.test(s)) return k;
  return 'other';
}

// The clip each kind plays (actor3d.js), and how far into it the garment is off.
export const UNDRESS_CLIP = {
  outer: 'unCoat', open: 'unButton', over: 'unOverhead', dress: 'unDress', bottoms: 'unTrousers', skirt: 'unSkirt',
  shoes: 'unShoes', hose: 'unHose', bra: 'unBra', pants: 'unPants', hat: 'unHat', scarf: 'unScarf', gloves: 'unGloves',
  belt: 'unBelt', other: 'unScarf',
};
export const RELEASE = {
  unCoat: 0.44, unButton: 0.66, unOverhead: 0.47, unDress: 0.68, unTrousers: 0.6, unSkirt: 0.46, unShoes: 0.78,
  unHose: 0.9, unBra: 0.66, unPants: 0.58, unHat: 0.4, unScarf: 0.62, unGloves: 0.7, unBelt: 0.62, redress: 0.62,
};
export const undressClip = (name) => UNDRESS_CLIP[garmentKind(name)] || 'unScarf';

// Cuts that are a coat over something: with the coat off, the shirt under it.
const OUTER_CUTS = new Set(['coat', 'jacket', 'bomber', 'duster', 'overcoat', 'trench', 'peacoat', 'parka', 'mac', 'labcoat', 'blazer',
  'gilet', 'cropjacket', 'poncho', 'sportcoat', 'robe', 'cardigan', 'suit', 'uniform', 'workvest', 'vest']);
// Cuts whose top runs past the hips into a skirt: a dress, which comes off whole.
const DRESS_CUTS = /^(dress|shift|maxi|knitdress|slip|gown|cassock|vatsuit)/;
const SKIRTS = new Set(['mini', 'pencil', 'aline', 'midi', 'longskirt']);

// A figure key with the first `off` of `layers` taken off. `soft` is a woman's figure; `mature` lets the last two
// layers go too (the figure draws the body under them only in the mature layer: room-people.js lookOf `groin`).
export function undressKey(key, layers, off, { soft = false, mature = false } = {}) {
  if (!key || !Array.isArray(layers) || !(off > 0)) return key;
  const gone = new Set(layers.slice(0, off).map(garmentKind)), left = new Set(layers.slice(off).map(garmentKind));
  const k = { ...key, wear: { top: true, legs: true, shoes: true, ...(key.wear || {}) } };
  if (gone.has('hat')) k.hat = '';
  if (gone.has('scarf')) k.scarf = '';
  if (gone.has('belt') && k.gear) k.gear = typeof k.gear === 'object' ? { ...k.gear, belt: false } : k.gear;
  if (gone.has('shoes')) { k.wear.shoes = false; delete k.boots; }
  // the top: a coat off leaves what was under it; every top off leaves the bra, or bare skin on a man
  const tops = ['outer', 'open', 'over', 'dress'], topsLeft = tops.some((t) => left.has(t)), topsGone = tops.some((t) => gone.has(t));
  const dressOff = gone.has('dress') || (topsGone && !topsLeft && DRESS_CUTS.test(k.cut || ''));
  if (topsGone && topsLeft && OUTER_CUTS.has(k.cut)) k.cut = left.has('open') ? 'oxford' : left.has('over') ? 'tee' : 'longsleeve';
  else if (topsGone && !topsLeft) k.cut = 'bra';
  // the bottoms: trousers, a skirt or a dress off leave the briefs
  const bottomsGone = gone.has('bottoms') || gone.has('skirt') || dressOff || (SKIRTS.has(k.bottoms) && gone.has('skirt'));
  const bottomsLeft = left.has('bottoms') || left.has('skirt');
  if (bottomsGone && !bottomsLeft) k.bottoms = soft ? 'pants' : 'trunks';
  // a dress was the top and the bottoms at once: the cut can't stay one, or the briefs never show
  if (dressOff && k.cut !== 'bra' && DRESS_CUTS.test(k.cut || '')) k.cut = 'bra';
  if (k.cut === 'bra' && !soft) k.wear.top = false;
  // the underwear itself, in the mature layer only
  if (mature && gone.has('bra') && k.cut === 'bra') k.wear.top = false;
  if (mature && gone.has('pants') && (k.bottoms === 'pants' || k.bottoms === 'trunks')) { k.wear.legs = false; k.bottoms = ''; }
  return k;
}
