// What a piece in a room offers, in the order the Room Stage's card lists it. Pure, so a gate can read
// it. The server sends each piece's `acts` (furnitureActs in server/engine/furnitureActions.js); a
// room with no server behind it, the Room Lab, works from the piece's own `verbs`.

const LABELS = {
  sit: 'Sit down', lie: 'Lie down', sleep: 'Sleep', lean: 'Lean on it', watch: 'Watch', open: 'Open',
  drink: 'Have a drink', fill: 'Fill up', shower: 'Take a shower', flush: 'Flush', pee: 'Pee', poop: 'Poop',
  helm: 'Take the wheel', chase: 'See her from astern', workspace: 'Cook', launder: 'Wash your clothes', dress: 'Change clothes', switch: 'Flick the switch', examine: 'Look closer',
  buyticket: 'Buy a ticket', buypack: 'Buy a pack', unscrew: 'Undo the screws', crawl: 'Crawl through', send: 'Send the lift',
  board: 'Work the board', start: 'Start it', stop: 'Shut it down', trip: 'Trip it', reset: 'Reset it',
};
// Most wanted first. Anything not listed goes after these and before `lean` and `examine`.
const RANK = ['helm', 'board', 'chase', 'start', 'reset', 'stop', 'trip', 'sit', 'lie', 'sleep', 'watch', 'open', 'dress', 'shower', 'pee', 'poop', 'flush', 'workspace', 'drink', 'fill'];
const LAST = ['lean', 'examine'];
const rankOf = (v) => { const i = RANK.indexOf(v); if (i >= 0) return i; const j = LAST.indexOf(v); return j >= 0 ? 100 + j : 50; };
const labelOf = (v) => LABELS[v] || v[0].toUpperCase() + v.slice(1);
const ON = new Set(['sit', 'lie', 'lean', 'watch']);

// `seats` is the layout's seats on this piece: a seat you can see is always a seat you can try.
const SLOT_BETS = [25, 100], BOOK_SLIP = 50;
export function pieceActs(piece, seats = []) {
  const acts = new Map();
  const add = (verb, cmd) => { if (verb && !acts.has(verb)) acts.set(verb, { verb, cmd: cmd ?? `${verb} ${ON.has(verb) ? 'on ' : ''}${piece.name}`, label: labelOf(verb) }); };
  // a slot machine (plugins/slots): Spin at the machine's own default, then the bigger bets, each naming this machine
  if (piece.form === 'slots') {
    add('spin', `spin ${piece.id}`);
    for (const n of SLOT_BETS) acts.set('spin:' + n, { verb: 'spin', cmd: `spin ${piece.id} ${n}`, label: `Spin ₵${n}` });
  }
  // a ship's helm (plugins/yacht): your hands on the wheel, or the view of her from outside
  if (piece.form === 'engineboard') add('board', 'engine board');
  if (piece.form === 'shiphelm' || piece.form === 'helmwing') { add('helm', 'helm'); add('chase', 'helm chase'); }
  // a bookie's window (plugins/bookie): odds, then a ₵50 slip on each side of each game the book's still open on
  const book = piece.board?.book;
  if (book?.by) {
    add('odds', 'odds');
    for (const g of book.games || []) {
      if (!g.open) continue;
      for (const [team, o] of [[g.away, g.awayOdds], [g.home, g.homeOdds]]) {
        if (team && Number.isFinite(o)) acts.set('punt:' + team, { verb: 'punt', cmd: `punt ${BOOK_SLIP} ${team}`, label: `₵${BOOK_SLIP} on ${team} at ${o.toFixed(2)}` });
      }
    }
    add('slips', 'slips');
  }
  for (const a of piece.acts || []) add(a.verb, a.cmd);
  if (!piece.acts) { for (const v of piece.verbs || []) add(v); if (piece.container) add('open'); }
  for (const s of seats) add(s.lie ? 'lie' : 'sit');
  // at a wardrobe you can change: the Room Stage opens the Pack on what you can wear (room-stage.js runAct, room-pack.js)
  if (piece.arche === 'wardrobe') add('dress', 'roompack');
  add('examine');
  // a bed is for lying on, though you can sit on one
  const first = piece.arche === 'bed' ? 'lie' : null;
  return [...acts.values()].sort((a, b) => (b.verb === first) - (a.verb === first) || rankOf(a.verb) - rankOf(b.verb));
}

// What a person offers you, in the same order the Room Stage's card lists it: Talk, and for a dancer on shift (`tip`
// on her, plugins/roomstage) a tip of each size and a private dance. Sat, Get up last. The Stage (room-stage.js) and a
// room walked in GLASS (panels/oneworld-card.js) both read it. Pure.
export { TIP_SIZES as PERSON_TIPS } from './tip-bills.js';
import { TIP_SIZES as PERSON_TIPS } from './tip-bills.js';
export function personActs(p, { sat = false } = {}) {
  const who = String(p.name || '').toLowerCase();
  return [{ verb: 'talk', label: 'Talk', cmd: `talk ${who}` },
    ...(p.tip ? PERSON_TIPS.map((n) => ({ verb: 'tip', label: `Tip ₵${n}`, cmd: `tip ${who} ${n}`, n })) : []),
    ...(p.tip ? [{ verb: 'lapdance', label: 'Private dance ₵150', cmd: `lapdance ${who}` }] : []),
    ...(sat ? [{ verb: 'stand', label: 'Get up', cmd: 'stand' }] : [])];
}

// What a vending machine offers (a piece of form `vendor` with `vend`, plugins/vending): a button for each flavour,
// `vend <machine> <item>`, and pulling it out from the wall to get at its plug. Pulled out, the plug comes first. The
// Room Stage's machine (panels/room-vendor.js) and GLASS's card both read it. Pure.
export function vendorActs(p) {
  const v = p.vend || {}, name = String(p.name || '').toLowerCase();
  const flav = (v.menu || []).map((m) => ({ verb: 'vendpress', item: m.item, label: `${m.label}${m.price ? ` ₵${m.price}` : ''}`, cmd: `vend ${name} ${m.item}` }));
  const nudge = { verb: 'nudge', label: v.out ? 'Push it back' : 'Pull it out from the wall', cmd: `nudge ${name} ${v.out ? 'back' : 'out'}` };
  if (!v.out) return [...flav, nudge];
  const plug = v.plugged === false ? { verb: 'plug', label: 'Plug it back in', cmd: `plug ${name}` } : { verb: 'unplug', label: 'Pull the plug', cmd: `unplug ${name}` };
  return [plug, nudge, ...flav];
}
