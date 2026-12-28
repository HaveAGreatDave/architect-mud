// THE ARRIVAL: how a prisoner comes into the block (docs/proposals/precinct-9.md, section 1).
//
//   Died wanted   you come to in the custodial vat at the end of the gangway, looking down it through the glass. An
//                 officer walks up while it drains, tells you where you are, throws you a jumpsuit and gives you your
//                 charge sheet. There's no dressing gantry down here (it's taller than the room), so you dress yourself.
//   Taken alive   you're stood on the gangway in the jumpsuit already, and he walks up with the sheet.
//
// The picture is the vat hall's own cycle (client/game/js/panels/room-vatcycle.js), started by `vat.emerging` as any
// respawn's is, and the lines here go out on the same clock, so the log and text rungs get the same scene in words.
// With no officer to spare nothing waits on one: the jumpsuit's on a hook and the sheet's on the bars.
//
// Which vat, and where he stands, are content: `flags.lockup.vat` on the block (docs/flags-keys.md). RAM only.
import { getZone, getLivePlayer } from '../../server/engine/world.js';
import { emit } from '../../server/engine/events.js';
import { sendToPlayer, sendToZone } from '../../server/engine/messaging.js';
import { VAT_DRESS_GRACE_MS } from '../../server/engine/gameLoop.js';
import { pathLength } from '../../client/shared/room-layout.js';
import { LOCKUP_TUNE, rows, wait, walk, doing, face, send, say, tell, redraw, takeOfficer, dismiss, hushTill, heckle } from './lockup.js';

// The vat cycle's own times (VAT_CYCLE), in ms. It's started at `tube`, the body already in the fluid: before that it's
// coming down a hose, and the camera would be up through this room's ceiling. regress.js holds these to the client's.
export const CYCLE = { tube: 7400, soakAt: 9000, drained: 11000, holdAt: 11300, caught: 12700, dressed: 13200, done: 16600, shut: 19600 };
export const ARRIVAL_TUNE = {
  SOAK: 5000,     // hanging in the full vat: the room loads, and he's on his way
  HOLD: 8000,     // stood in the open vat while he talks: his second line takes about five seconds to say
  THROW: 1150,    // from the start of his throw to it leaving his hand
  K: 1,           // every wait times this (regress plays it fast)
};
const T = ARRIVAL_TUNE;

const pick = (list) => list[Math.floor(Math.random() * list.length)];
const HELLO = ['There you go. Breathe.', "All right, you're out. Take a second.", 'Easy. Cough it up, everybody does.'];
const WHY = ['You died with a warrant out, so they sent you to us. This is Precinct 9.', 'This is Precinct 9. You were wanted when you went down, so you came out here.',
  "You're under arrest. You were already under arrest, you just died first."];
const PUT_ON = ['Put this on.', 'Here. Cover up.', 'Catch.'];
const SHEET = ["That's your charge sheet. $m. It's all on there.", "Here's your sheet. $m, and the fine's at the bottom.", "This is yours. $m. Don't lose it, I'm not printing another."];
const CELLS = ['Any cell with the door open is free. Take one.', "Take any cell that's open. Leave the locked ones alone.", "Find yourself a bunk. Somebody'll come and get you when it's time."];
const HECKLES = ['What did they get you for?', 'First time?', 'Is it cold out?', 'You got any smokes?'], WET = ["You're dripping everywhere.", 'Did it hurt?', 'Mind the floor. I have to look at that floor.'];
export const LINES = { HELLO, WHY, PUT_ON, SHEET, CELLS, HECKLES, WET };

let BLOCK = null, inside = () => false, dress = async () => {};
/** index.js says which room, who's still doing time, and how somebody's put in the jumpsuit. */
export function initArrival(o) { BLOCK = o.zone; inside = o.inside; dress = o.dress; }

let vatFreeAt = 0;
/** Whether the vat can take somebody now. One body at a time: anybody else wakes on the gangway, dressed. */
export const vatFree = (now = Date.now()) => !!rows()?.vat && now >= vatFreeAt;

// When a moment of the vat's cycle comes, in ms from the wake, with its two stops in it (room-vatcycle.js atOf)
export const when = (at, { soak = T.SOAK, hold = T.HOLD } = {}) => at - CYCLE.tube + (at > CYCLE.soakAt ? soak : 0) + (at > CYCLE.holdAt ? hold : 0);

const text = (id, message) => { if (getLivePlayer(id)) sendToPlayer(id, { type: 'output', message }); };
const vatText = (id, words) => text(id, `<span class="clone-vat-message">${words}</span>`);

/**
 * Play somebody's arrival. `info` is { vat, mins, notice }: whether they're in the vat, the sentence in words, and what
 * puts the booking record in front of them. Resolves when the officer's gone back up. Never throws.
 */
export async function arrive(player, info) {
  const id = player.id, t0 = Date.now(), at = (ms) => wait(t0 + ms * T.K - Date.now());
  const spots = rows()?.vat, o = spots ? takeOfficer({ any: true }) : null;
  try {
    if (info.vat) await fromVat(player, info, { o, spots, t0, at });
    else await onFoot(player, info, { o, spots, at });
  } catch (e) { console.error('[jail] arrival:', e.message); if (inside(id)) { await dress(player).catch(() => {}); info.notice(); } }
  finally { if (o) { dismiss(o); redraw(); } if (info.vat) setTimeout(() => { player._vatDressing = false; }, VAT_DRESS_GRACE_MS).unref?.(); }
}

const inFront = (spots) => ({ face: face(spots.post, spots.out) });
// How long his walk in from Holding takes, in ms
const walkIn = (to) => { const { way } = rows(); return pathLength([...way, to]) / LOCKUP_TUNE.WALK * 1000; };
function comeIn(o, to, then, line) {
  walk(o, [...rows().way, to], then);
  send(o, BLOCK);
  tell(line);
  redraw();
}
// He holds the sheet out and says how long, and the record's in your hand
async function giveSheet(player, info, { o, spots, at, from }) {
  doing(o, { clip: 'giveSheet', clipT0: Date.now(), face: face(spots.give, spots.out) });
  say(o, pick(SHEET).replace('$m', info.mins));
  redraw();
  await at(from + 1700);   // long enough to see it's a sheet of paper, before the record's over the top of it
  if (inside(player.id)) info.notice();
  await at(from + 4600);
  doing(o, { face: face(spots.give, spots.out) });
  say(o, pick(CELLS));
  redraw();
  await at(from + 6600);
  const ms = walk(o, [spots.give, ...[...rows().way].reverse()], { face: [1, 0] });
  redraw();
  await at(from + 6600 + ms * 0.6);
  if (inside(player.id)) heckle(info.vat ? [...HECKLES, ...WET] : HECKLES);
  await at(from + 6600 + ms);
}

async function fromVat(player, info, { o, spots, t0, at }) {
  const id = player.id, soak = T.SOAK, hold = o ? T.HOLD : 0, on = (ms) => when(ms, { soak, hold });
  player._vatDressing = true;   // nobody's charged for having nothing on while they're being printed (plugins/surveillance)
  vatFreeAt = t0 + on(CYCLE.shut) * T.K;
  hushTill(t0 + (on(CYCLE.done) + 14000) * T.K);
  emit('vat.emerging', { actor: player, zone: BLOCK, t0: t0 - CYCLE.tube, soak, hold });

  // he's there as the last of the fluid goes
  if (o) {
    await at(Math.max(1200, on(CYCLE.drained) - walkIn(spots.post)));
    comeIn(o, spots.post, inFront(spots), `${o.name} comes in from Holding with an orange jumpsuit under one arm.`);
  }
  await at(on(CYCLE.drained));
  vatText(id, "The fluid drops past your face and your chest and is gone down the drain. The glass slides round out of the way. You're stood on a wet grate with nothing on, and it's cold down here.");
  if (o) {
    doing(o, { clip: 'write' });
    redraw();
    await at(on(CYCLE.holdAt) + 300);
    say(o, pick(HELLO));
    await at(on(CYCLE.holdAt) + 2700);
    say(o, pick(WHY));
    await at(on(CYCLE.caught) - T.THROW - 550);
    doing(o, { clip: 'tossKit', clipT0: Date.now(), toss: [...spots.out, 1.3] });
    say(o, pick(PUT_ON));
    sendToZone(BLOCK, { type: 'zone_event', message: `${o.name} throws ${player.handle} the jumpsuit.`, refresh: true }, id);
    text(id, `${o.name} throws you the jumpsuit.`);
    redraw();
  }
  await at(on(CYCLE.caught));
  await dress(player);
  await at(on(CYCLE.dressed));
  vatText(id, o ? "You catch it and pull it on over wet skin. It's orange, it's thin as paper, and it says DETAINEE across the back."
    : "There's an orange jumpsuit on a hook by the vat, and a pair of shoes under it. You pull it all on over wet skin. It says DETAINEE across the back.");
  if (o) {
    await at(on(CYCLE.caught) + 700);
    walk(o, [spots.post, spots.give], { face: face(spots.give, spots.out) });
    redraw();
    await at(on(CYCLE.done) - 900);
    await giveSheet(player, info, { o, spots, at, from: on(CYCLE.done) - 900 });
    return;
  }
  await at(on(CYCLE.done) + 200);
  noOfficer(player, info);
}

async function onFoot(player, info, { o, spots, at }) {
  if (!o) { await at(700); noOfficer(player, info); return; }
  hushTill(Date.now() + 24000 * T.K);
  await at(1800);
  comeIn(o, spots.give, { face: face(spots.give, spots.out) }, `${o.name} comes in from Holding with a sheet of paper.`);
  const there = 1800 + walkIn(spots.give) + 200;
  await at(there);
  await giveSheet(player, info, { o, spots, at, from: there });
}

function noOfficer(player, info) {
  if (!inside(player.id)) return;
  text(player.id, `Your charge sheet is clipped to the bars. ${info.mins}.`);
  info.notice();
}

/** The vat's room and spots, for whoever wants to know there's one (regress). */
export const vatOf = () => getZone(BLOCK)?.flags?.lockup?.vat || null;
export const _test = { reset() { vatFreeAt = 0; } };
