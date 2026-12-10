// What kind of drunk somebody is. Every NPC has one: `flags.drunk_type` if a dev set it (the NPC editor's
// "Drunk" field), otherwise rolled from their name, so the same person is the same drunk every night and on
// every server. plugins/patrons reads it to decide what they do at each stage of the evening; the dev panel
// reads it to show the rolled default.
//
// Each type has a weight (how common it is among the rolled), a label, and lines for three stages: `merry`
// (tipsy 1), `loose` (2) and `gone` (3). A line is an emote after the NPC's name. The verbs in them are chosen
// to match client/shared/npc-acts.js, so ROOM plays the clip: "sways on their stool", "throws up", "swings at".
// `{other}` is somebody else in the room, and a line with it is skipped when there's nobody.

export const DRUNK_TYPES = Object.freeze({
  happy: {
    label: 'Happy', weight: 26,
    merry: ['laughs at nothing in particular.', 'grins round the room.', 'hums along to something only they can hear.'],
    loose: ['claps {other} on the shoulder like an old friend.', 'tells {other} they are a good person, really.', 'starts a song and forgets how it goes.', 'dances a little on the spot.'],
    gone: ['sways on their stool, beaming.', 'tells the whole room they love them.', 'stumbles going for the toilets and laughs about it.', 'throws up, then says sorry to everyone, cheerfully.'],
  },
  chatty: {
    label: 'Chatty', weight: 18,
    merry: ['leans in to tell {other} something.', 'talks over the set.'],
    loose: ['explains their whole job to {other}, who did not ask.', 'leans in too close to {other}.', 'points at {other} to make a point.'],
    gone: ['repeats the same story to {other}, louder.', 'sways on their stool, mid-sentence.', 'loses the thread and stares at the bar.'],
  },
  weepy: {
    label: 'Weepy', weight: 12,
    merry: ['goes quiet over the glass.', 'sighs into the drink.'],
    loose: ['tells {other} about an ex.', 'wipes their eyes with a sleeve.', 'stares at nothing.'],
    gone: ['cries into the drink.', 'puts their head down on the bar.', 'throws up, and cries about that too.'],
  },
  sloppy: {
    label: 'Sloppy', weight: 16,
    merry: ['slops some of the drink on the bar.', 'knocks the glass and catches it.'],
    loose: ['sways on their stool.', 'misses the bar putting the glass down.', 'drops a coaster and stoops for it twice.'],
    gone: ['falls over getting off the stool.', 'throws up on the floor.', 'wobbles, grabs the bar, and stays there.', 'lolls against the bar, eyes half shut.'],
  },
  restrained: {
    label: 'Restrained', weight: 16,
    merry: ['nurses the drink.', 'nods along to the room.'],
    loose: ['sits very still, very carefully.', 'checks their watch, then orders anyway.', 'folds their arms and watches the set.'],
    gone: ['puts a hand flat on the bar to stay level.', 'speaks very slowly and very precisely to nobody.', 'pays up and sets the glass down exactly in the middle of the mat.'],
  },
  angry: {
    label: 'Angry', weight: 12,
    merry: ['glares at the set.', 'mutters about the prices.'],
    loose: ['stares at {other} a beat too long.', 'slams the glass down.', 'asks {other} what they are looking at.'],
    gone: ['squares up to {other}.', 'shoves {other}.', 'slams a fist on the bar.'],
  },
});
export const DRUNK_KEYS = Object.freeze(Object.keys(DRUNK_TYPES));

// FNV-1a with murmur3's finaliser (an inline FNV clusters names a letter apart)
function hash32(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}

/** The type rolled from a name alone, ignoring any flag. */
export function rolledDrunkType(name) {
  const total = DRUNK_KEYS.reduce((s, k) => s + DRUNK_TYPES[k].weight, 0);
  let r = hash32(`drunk|${String(name || '').trim().toLowerCase()}`) % total;
  for (const k of DRUNK_KEYS) { r -= DRUNK_TYPES[k].weight; if (r < 0) return k; }
  return DRUNK_KEYS[0];
}

/** An NPC's drunk type: the set flag if it's a real one, otherwise the roll. */
export function drunkTypeOf(npc) {
  const set = npc?.flags?.drunk_type;
  return set && DRUNK_TYPES[set] ? set : rolledDrunkType(npc?.name || npc?.id);
}
