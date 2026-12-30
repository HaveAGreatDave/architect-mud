// Every line the column says, in one place. People in it talk the way people talk: they want the toll,
// they'd sooner have it than a fight, and nobody explains the skulls (docs/lore-wildblood.md).
export const pick = (list) => list[Math.floor(Math.random() * list.length)];
export const amb = (t) => `<span class="msg-ambient">${t}</span>`;
export const amber = (t) => `<span class="text-amber">${t}</span>`;
export const red = (t) => `<span class="text-red">${t}</span>`;
export const dim = (t) => `<span class="text-dim">${t}</span>`;
export const green = (t) => `<span class="text-green">${t}</span>`;
export const cb = (t) => dim(`CB: “${t}”`);

// ── Somebody standing by the road ──
export const COMING = [
  'Drums, a long way off, and dust under them.',
  'The ground starts to hum. There are engines coming, a lot of them.',
  'A line of black smoke is coming along the road, and you can hear drums.',
];
export const PASSING = [
  'The column goes by. Bikes, then cars with spikes welded down the doors, then the Howl, tall as a house, with skulls knocking along its flanks. Fire goes up off the stacks. Somebody on a pole swings out over your head and back.',
  'The Howl goes past close enough to feel the heat. A man is beating a drum the size of a door on the wagon behind it. The riders on the poles look down at you as they go over.',
];
export const PASSED = ['The last of it goes by, a rattling cage with nothing in it, and the noise goes with it.'];
export const STANDING = {
  yard: 'The column is in the yard, nose to tail, engines ticking as they cool. People are up on the Howl with welding masks on.',
  water: 'The column has pulled up at the shore and the cart has its hose in the water.',
  north: 'The column is standing at the North Gate with its engines running.',
  gate: 'The column is standing in the road outside, with its engines running. It isn\'t coming in.',
};

// ── The hail ──
export const HAIL = {
  truck: [
    'A loudhailer, over the drums: "You in the truck. Toll. It\'s $price, or we have some of the load. Slow down and say which."',
    '"Morning. Road toll." The loudhailer squeals. "$price, or a share of what you\'re carrying. Your choice."',
  ],
  racer: ['A loudhailer: "Nice machine. Toll\'s $price. Don\'t make us chase it, we\'ll feel silly."'],
  foot: [
    'The front of the column slows beside you. A woman leans out over the spikes. "Toll. It\'s $price if you\'ve got it."',
    'A bike swings round you and stops. "$price to use the road," the rider says. "Same as anybody."',
  ],
};
export const SLOWS = 'The whole column slows down with you.';
export const STOPS = 'The column comes right up to you and stops. The Howl stands over you with its engine running.';
export const STOPS_SHORT = 'The column stops down the road from you and leaves its engines running. The bike stays with you.';
export const FRIEND = [
  'The Howl\'s horn goes twice. Up on the hull somebody puts a hand up, and the column makes room for you.',
  'A pole swings out and the rider on the end of it waves. They know you. They keep going.',
];
export const HOSTILE = [
  'The drums stop. Then the loudhailer: "That\'s one of theirs." The drums start again, faster.',
  'Somebody on the hull points at you, and nobody asks for a toll. The front cars pull out of the line.',
];
export const GRUDGE = 'Somebody on the hull recognises you. "That\'s the one who shot at us." The front cars pull out of the line.';
export const PAID = [
  'A rider comes alongside and holds a bucket on a stick up to your window. The money goes in the bucket. "Ta. You\'re good till we\'re next home."',
  '"$price. Lovely." The loudhailer clicks off, and the column pulls round you.',
];
export const PAID_LOAD = [
  'They do it moving. Two of them drop off a pole onto your trailer, throw $what across to the cart and jump after it. "Ta. Drive safe."',
];
export const POCKETS = [
  '"What\'ve you got, then?" They count it. "$price. That\'ll do. Go on."',
];
export const SKINT = [
  '"Nothing? What, nothing at all?" There\'s a bit of talk up on the hull. A bottle of water lands by your feet. "Go on, get off the road. You look terrible."',
];
export const SILENT = '"That\'s a no, then." The loudhailer clicks off.';
export const REFUSED = '"Suit yourself." The loudhailer clicks off, and the drums change.';
export const RUNS = 'You\'re leaving the column behind. The drums change, and headlights come round in your mirrors.';
export const NOBODY_LEFT = 'Somebody shouts something at you off the hull. There\'s nobody left in the line to send after you, and it rolls on.';

// ── The chase ──
export const SENT = [
  'The hunters swing out of the line and come after you, spikes first.',
  'Two cars and a bike peel off the front of the column. They\'re coming for you.',
];
export const SENT_FOOT = 'A bike and two cars come off the road straight at you.';
export const RAMMED = [
  'A hunter hits you square in the back and its spikes screech down the bodywork.',
  'Something slams into you from behind. The whole cab jumps.',
  'One of them leans on you, all the way down one side. Metal comes off, and it isn\'t theirs.',
];
export const YOU_RAM = [
  'You turn into $who and feel it go. Bits of it bounce past the window.',
  'You put your bumper into $who. It fishtails and comes back.',
];
export const LOST_THEM = [
  'The headlights drop back, and then there aren\'t any. They\'ve turned round.',
  'They\'ve given up. You can see them stopped in the road behind you, getting smaller.',
];
export const SAFE_HERE = 'They pull up at the edge of the hardtop and sit there with their engines running. Then they turn round.';
export const BORED = 'The horn goes, a long way back. Whatever it means, the hunters break off and go home.';
export const CLOSE_IN = 'You\'ve stopped. They come in on both sides of you and stop too.';

// ── Coming aboard ──
export const BOARD_TRUCK = 'A pole swings over the cab and somebody lets go of it. Boots on the roof, then a bar in the door.';
export const BOARD_RACER = 'A pole swings over and a hand gets you by the harness and lifts you out of the seat.';
export const BOARD_FOOT = 'They get down. They aren\'t in any hurry about it.';
export const UNLOADING = 'Behind you they\'ve already got the trailer doors open and a line of people passing your load across.';
export const EMPTY = '"There\'s nothing in it." "What do you mean, nothing?" They look at you as though you did it on purpose.';
export const TOOK_LOAD = 'The last of $what goes over the side of the cart. A whistle goes, everybody lets go of what they were doing, and they\'re gone.';
export const TOOK_NOTHING = 'A whistle goes. Everybody lets go of what they were doing, and they\'re gone.';
export const BEAT_THEM = 'That was the last of them. Whoever\'s still in the cars looks at you, and then at the ones on the ground, and they turn round and go.';
export const BEAT_THEM_LOAD = 'Your load\'s still where you left it.';

// ── Hitting it ──
export const HIT = ['A hit on $who. $pct% of it left.', '$who takes it and keeps going. $pct% left.'];
export const WRECKED = {
  howl: 'The Howl stops. The stacks go out one at a time. Then something under the cab lets go, and the front of it goes up like a chimney. The drums have stopped.',
  cart: 'The Slake cart goes over on its side and splits. All that water, straight into the ground.',
  drum: 'The drum wagon burns. One of the drums rolls off it and goes a long way down the road on its own.',
  hunter: 'The hunter digs its spikes into the road and goes over them, end over end. The driver crawls out of the wrong window and runs for the line.',
  pole: 'The pole truck folds up. The riders come down off the poles a long way and get up again, mostly.',
  runner: 'The hound-runner goes into the ditch and the empty cage goes over the top of it.',
  bike: 'The bike goes out from under the rider. They get up, look at it, and leg it back to the line.',
};
export const ROUT = 'With the Howl gone nobody\'s keeping time. The rest of them close up and run for home.';
export const PEOPLE = 'They stop just long enough to pick their people up.';

// ── What a wreck has in it ──
export const STRIP = 'You go through what\'s left of $who. $what.';

// ── The CB ──
export const ROAD_WORD = [
  'Column\'s on the $road. If you don\'t want to pay it, don\'t be on it.',
  'They\'re on the $road now, the lot of them. I counted nine.',
  'Heads up, the Wildblood column\'s just turned onto the $road.',
];
export const ROAD_CLEAR = ['Column\'s gone home. Road\'s clear, for a bit.'];
export const AHEAD = [
  'You\'ve got the column in front of you, about $km kilometres. Have the money ready or turn round.',
  'That smoke ahead of you is the column. $km kilometres, I\'d say.',
];
export const CB_WRECK = 'One of theirs is burning on the $road. Somebody\'s had a go at the column.';
export const CB_ROUT = 'The Howl\'s down. I\'m looking at it. The Howl is actually down.';

// ── The Cages ──
export const WAKE = 'You come round on straw with your boots still on and a blanket over you. You\'re in a cage on a chain, and somebody\'s left the door of it open. You climb down.\n'
  + '"You\'re all right," somebody says. "You hit your head. That was mostly us." The way out to the street has a gate across it, and the gate\'s shut.';
export const HELD = 'The gate\'s shut.';
export const FREED = {
  served: 'Hasp gets up and winds the gate open. "Right, off you go," he says. "You\'ve been no trouble." Somebody walks you up to the North Gate and lets you out onto the road.',
  plead: '"Oh, go on, then." Hasp goes over to the winch. "I\'m not made of stone. Don\'t tell Ferrous." You\'re walked up to the North Gate and let out onto the road.',
  ransom: '"$price. Lovely, thank you." Hasp writes it in his book and winds the gate open. You\'re walked up to the North Gate and let out onto the road.',
  pried: 'The pin goes. You lift the gate an inch at a time so it doesn\'t squeak, roll under it, and go out through a gap in the town wall that somebody has been meaning to fix. You\'re on the road outside the North Gate.',
};
export const LIFT = '"If you want a lift home, the column stops here on its way out. Tell them I said." (Your next ride with the column is free.)';
export const PLEAD_NO = [
  '"I hear you," says Hasp. "I do. Ask me again in a minute."',
  '"That\'s a good one. The last fella had a better one, though."',
  '"I can\'t, not yet. They\'ll be back in to check."',
];
export const PLEAD_WAIT = '"I said in a minute."';
export const PRY_START = 'You get your fingers round the pin at the bottom of the gate and start working it. It\'s stiff.';
export const PRY_GOING = ['The pin turns a bit. Rust comes off on your hands.', 'The gate rattles. You stop until it stops.'];
export const PRY_NO = 'The pin squeals. "Leave that," says Hasp, not looking up. You\'ll have to give it a while before you try again.';
export const PRY_WAIT = 'Hasp is still looking at you. Give it a while.';
export const NO_RANSOM = '"It\'s $price," says Hasp. "You haven\'t got $price. It\'s all right, I can count."';
export const HELD_HELP = (link) => `They'll let you out in a while whatever you do. Sooner than that, you can ${link('plead')} with the turnkey, pay the ${link('ransom')}, or ${link('pry')} at the gate when nobody's looking.`;
export const HELD_BEATS = [
  'Hasp comes round with a tin cup of water and waits while you drink it. It\'s clean.',
  '"Not long now," says Hasp. "Nobody likes having you in here, you know. It\'s just what we do."',
];
export const TAKEN = '☠ You go down, and somebody catches you.';

// ── The rest of the chase's lines ──
export const ALL_WRECKED = 'There\'s nothing left on the road that can catch you.';
export const TOOK_CASH = 'Somebody goes through your pockets, quite politely, and takes $price. A whistle goes, and they\'re gone.';
export const BACK_IN = 'You\'re back at the wheel before they\'ve finished. They drop what they\'re holding and run for the cars.';
export const TOLL_HELP = (link, load) => `${link('toll', 'pay')}, ${load ? `${link('toll', 'cargo')}, ` : ''}or ${link('toll', 'refuse')}.`;
export const NO_TOLL = 'Nobody\'s asking you for a toll.';
export const TOO_LATE = 'They aren\'t asking for money.';
export const PAID_LATE = 'You hold the money up where they can see it. The cars drop back, a bike comes alongside, and a hand takes it. "$price. That\'s the late price."';

// ── Riding along ──
export const RIDE_UP = 'Somebody lets a rope down off the Howl and you go up it. They shove along to make room for you.';
export const RIDE_NO = {
  far: 'You\'ll have to be standing next to it, and it has to have stopped.',
  stranger: '"Friends only, sorry," says the rider on the running board. "Get to know us a bit."',
  seat: 'Get out of what you\'re driving first.',
  rout: 'They aren\'t taking anybody. They want to get home.',
};
export const RIDE_OFF = 'You go down the rope and somebody drops your things after you.';
export const RIDE_MOVING = 'It\'s doing sixty. Wait till it stops.';
export const RIDE_STOP = 'The Howl slows down and stops. You\'re outside $where. ';
export const RIDE_GO = 'The horn goes and the Howl pulls away.';
export const RIDE_WRECK = 'The Howl lurches and stops, and it\'s on fire. Somebody grabs you by the collar and throws you onto the back of a pole truck, and the rest of them run for home with you hanging on.';

export const act = (action, target = '', text = `${action} ${target}`.trim()) =>
  `<span class="action-link verb-teach" data-action="${action}"${target ? ` data-target="${target}"` : ''} title="${text}">${text}</span>`;
