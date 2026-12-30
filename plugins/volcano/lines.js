// What an eruption is in words. {way} is the compass bearing of the mountain from whoever's reading, {name} what it's called.
// `open` is for somebody who can see out, `in` for somebody who can only feel it.
export const RUMBLE = {
  open: 'The ground starts to shake. Small stones come rattling down off {name}.',
  in: 'The floor starts to shake, and everything loose in the room rattles.',
};
export const BURST = {
  near: {
    fountain: { open: '{name} goes up. Lava stands out of the crater as high as a tower block, and the noise gets to you a moment after the light.', in: 'Something enormous lets go outside. The walls jump, then settle into a steady roar.' },
    blast: { open: 'The top of {name} disappears into a black column going straight up. Then the sound hits you, and you find you\'ve crouched down.', in: 'There\'s one bang, so deep you feel it in your teeth. Dust comes down off the ceiling.' },
    overflow: { open: 'The crater of {name} brims over without any fuss, and the lava starts down the old channels.', in: 'The shaking stops. There\'s a long low hiss outside, like a pan left on.' },
    steam: { open: 'A white jet screams out of the top of {name}. It\'s only steam, but it\'s a lot of steam.', in: 'Something outside starts to scream like a kettle the size of a house.' },
  },
  mid: {
    fountain: 'There\'s a red light on {name}, off to the {way}, and a long rumble after it.',
    blast: 'A black column is climbing out of {name}, off to the {way}. The bang takes a while to reach you.',
    overflow: 'A bright line of lava is creeping down the side of {name}, off to the {way}.',
    steam: 'A white plume goes up from {name}, off to the {way}.',
  },
  far: { blast: 'Far off to the {way}, a column of ash is climbing out of {name}. A good while later you hear a thump.' },
};
export const OVER = { open: '{name} settles down. The roaring drops to a grumble, then to nothing much.', in: 'The shaking dies away.' };
export const QUAKE = {
  small: { open: 'The ground gives a short, hard shiver.', in: 'The floor gives a short, hard shiver.' },
  big: { open: 'The ground lurches under you and dust jumps off everything at once.', in: 'The floor lurches, and something falls over in another room.' },
};
export const DUE = ' The wind is bringing the ash your way. You have {time}.';
export const ASH = {
  start: 'Grey flakes start coming down. It\'s ash off {name}, and it\'s gritty between your teeth.',
  thick: '<span class="text-red">The ash is coming down too thick to breathe. Get indoors, or put on a mask that seals.</span>',
  masked: 'The ash is coming down thick now. You can hear your own breath in the mask.',
  over: 'The ash stops falling. Everything it landed on is the same grey.',
};
export const BOMB = {
  hit: '<span class="text-red">A lump of burning rock comes down almost on top of you, and a piece of it catches you across the {part}.</span> (−{n})',
  near: 'A burning rock the size of a car comes down to the {way} and bursts.',
};
export const LOOK = {
  fountain: '{name} is erupting to the {way}, a fountain of lava standing over the crater.',
  blast: '{name} is erupting to the {way}, under a column of ash that takes up half the sky.',
  overflow: 'Lava is running down the side of {name}, to the {way}.',
  steam: 'Steam is roaring out of the top of {name}, to the {way}.',
};
