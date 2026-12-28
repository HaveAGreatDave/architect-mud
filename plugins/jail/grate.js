// plugins/jail/grate.js
//
// THE WAY OUT THROUGH THE DRAIN (docs/proposals/precinct-9.md, section 7). A steel grate at the foot of the wash block's
// wall, four screws, and the sewer behind it. `unscrew` it from either side with something tagged `screw_tool`, then
// `crawl`. A prisoner who goes through has escaped, which index.js's own escape code sees and charges for; somebody
// coming the other way is only a visitor.
//
// Which pieces and which rooms are content: `flags.drain_grate` on the two furniture rows (docs/flags-keys.md). One is
// in the cell block and says where an officer stands to look at it; the other is wherever the drain comes out.
//
//   - One grate, so one state for both sides: how far through the screws anybody's got, and whether it's off.
//   - Stop, and the loose screws are pushed back in: an officer sees nothing. He catches whoever's working at it as he
//     walks in, or whoever had it off, if they're still there.
//   - He looks in on the way to his round (lockup.js `playRound`), and always says he's coming: boots on the stair first.
//   - Off, it stays off until the next officer sees it, so other people can follow. After somebody's gone that's soon.
//
// RAM only. A restart puts it back on the wall.
import { getZoneFurniture, getZonePlayers, getLivePlayer, getMinimapData, getZone } from '../../server/engine/world.js';
import { registerActivity } from '../../server/engine/activity-tick.js';
import { setPosture } from '../../server/engine/posture.js';
import { on, emit } from '../../server/engine/events.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { resolveInventoryItem } from '../../server/engine/inventory.js';
import { sendToPlayer, sendToZone, teachVerb } from '../../server/engine/messaging.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { addDirt } from '../../server/engine/hygiene.js';
import { whereIs } from '../roomstage/index.js';
import { walk, face, wait, say, tell, send, redraw, doing, hurry, LOCKUP_TUNE } from './lockup.js';

const MIN = 60_000;
export const GRATE_TUNE = {
  SCREW: 40_000,          // one screw, for one person
  SCREWS: 4,
  BOOTS: 9_000,           // between the boots on the stair and somebody in the doorway
  BOOTS_AFTER: 5_000,     // and when he's only come from the Block
  OPEN: 10 * MIN,         // how long it stays off with nobody down there to see it
  ALARM: 25_000,          // from somebody getting out to an officer on his way down
  HEAD_START: 60_000,     // and to the police setting off: nobody knows where the drain comes out till somebody's looked
  OPEN_AFTER: 90_000,     // and to it being put back, when there's nobody to see him do it
  REACH: 1.6,             // metres: further off than this and you've stopped
  SCRAPE: 11_000,         // between one scrape of the blade and the next, as anybody hears it
};
const T = GRATE_TUNE, POSTURE = 'unscrewing';
const pick = (list) => list[Math.floor(Math.random() * list.length)];
const COUNT = ['None', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];
const nth = (n) => ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][n - 1] || `${n}th`;

const LOOK_LINES = ["Don't be all day in here.", 'Everybody decent?', "Water's off at ten.", 'Who left that running?'];
const CAUGHT_LINES = ["Give me that. You've got to be joking.", "No. Up. Hand it over.", 'Four screws, and you thought nobody would come down?'];
const OPEN_LINES = ["Who's had this off?", 'Oh, for God\'s sake. Not again.', "That's supposed to be on the wall."];
const GONE_LINES = ["We're one short. Somebody ring upstairs.", "They've gone out through the drain. Get me four new screws.", "One gone. That's my evening, then."];
const FREE_LINES = ["You don't even live here. Right, you can stop, then.", 'Visiting, are we? You can visit for longer.'];

// The rooms of the cell block, who's doing time, how wanted somebody is, and what being caught costs (index.js)
let host = { rooms: () => [], inside: () => false, more: async () => null, stars: async () => 0 };
export const initGrate = (h) => { host = { ...host, ...h }; };

// ── the grate ───────────────────────────────────────────────────────────────────────────────────────
// `done` is ms of work so far, `off` it's on the floor, `hands` who's had a go at it since it was last put right and with
// what, `gone` who's got out through it, `officer` the one stood in the room now
const fresh = () => ({ done: 0, off: false, hands: new Map(), gone: [], officer: null, scraped: 0 });
let G = fresh(), shut = null;
const screwsOut = () => Math.min(T.SCREWS, Math.floor(G.done / T.SCREW));

const isGrate = (f) => !!f?.flags?.drain_grate;
const grateIn = (zoneId) => (zoneId ? getZoneFurniture(zoneId).find(isGrate) : null) || null;
// The side in the cell block is the one an officer can stand at. Its room, looked for once and then no more than once a
// minute, since a world without one asks on every look round
let inner = null, lookedAt = 0;
export function washZone() {
  if (inner && grateIn(inner)) return inner;
  if (Date.now() - lookedAt < MIN) return null;
  lookedAt = Date.now();
  return (inner = host.rooms().find((z) => grateIn(z)?.flags.drain_grate.stop) || null);
}
const innerRow = () => grateIn(washZone());
const otherSide = (zoneId) => grateIn(zoneId)?.flags.drain_grate.to || null;
const sides = () => { const w = washZone(); return w ? [w, otherSide(w)].filter(Boolean) : []; };
const working = (zoneId) => (getZonePlayers(zoneId) || []).map((p) => getLivePlayer(p.id) || p).filter((p) => p.posture === POSTURE);
const changed = () => { for (const z of sides()) { const f = grateIn(z); if (f) emit('furniture.changed', { zoneId: z, id: f.id }); } };
const noise = (params, gain, zones = sides()) => { for (const z of zones) sendToZone(z, { type: 'audio_sfx_proc', gain, params: { ...params, seed: (Math.random() * 0xffffffff) >>> 0 } }); };
const line = (id, message) => sendToPlayer(id, { type: 'output', message });

export const grateOff = () => G.off;
/** Is there anybody in the wash block for an officer to look in on? */
export const washWatched = () => !!washZone() && (getZonePlayers(washZone()) || []).length > 0;
/** And is somebody in there at work on it, or is it off? */
export const washBusy = () => !!washZone() && (G.off || working(washZone()).length > 0);

// ── at work on it ───────────────────────────────────────────────────────────────────────────────────
function stop(player, message) {
  const p = getLivePlayer(player.id) || player;
  delete p.unscrewState; p._doing = null;
  if (p.posture === POSTURE) setPosture(p, 'standing');
  if (message) line(p.id, message);
  changed();
}
const putBack = () => (screwsOut() ? ' You push the loose screws back in with your thumb. From the door it looks right.' : '');

registerActivity({
  posture: POSTURE,
  stateKey: 'unscrewState',
  onTick: (player, st, now) => {
    if (player.current_zone !== st.zone || !grateIn(st.zone)) return stop(player, 'You leave the grate alone.');
    if (G.off) return stop(player);
    // walked off, in a room where the server knows where you're stood (it hears when you stop, so not at once)
    const by = grateIn(st.zone).flags.drain_grate.by, w = whereIs(player.id);
    if (by && now - st.since > 5000 && w?.zone === st.zone && Array.isArray(w.at) && Math.hypot(w.at[0] - by[0], w.at[1] - by[1]) > T.REACH) return stop(player, `You leave the grate alone.${putBack()}`);
    const was = screwsOut();
    G.done += Math.max(0, Math.min(2500, now - st.at));
    st.at = now;
    const n = screwsOut();
    if (n >= T.SCREWS) return lift(player);
    if (n > was) {
      const left = T.SCREWS - n;
      for (const z of sides()) for (const p of working(z)) line(p.id, `The ${nth(n)} screw comes out. ${COUNT[left]} to go.`);
      noise({ action: 'impact', surface: 'metal', intensity: 0.25, weight: 0.1 }, 0.5);
      changed();
    } else if (now - G.scraped > T.SCRAPE) { G.scraped = now; noise({ action: 'scrape', surface: 'metal', intensity: 0.35 }, 0.4); }
  },
  onAbandon: (player) => stop(player, `You get up from the grate.${putBack()}`),
});
on('player.stop', ({ player, stopped }) => {
  if (player.posture !== POSTURE) return;
  stop(player, `You leave the grate alone.${putBack()}`);
  stopped.push('unscrewing the grate');
});

// The last screw: it's off, and lies on the floor
function lift(player) {
  G.off = true;
  noise({ action: 'impact', surface: 'metal', intensity: 0.6, weight: 0.5 }, 0.8);
  for (const z of sides()) {
    const hands = working(z);
    for (const p of hands) stop(p);
    const mine = z === player.current_zone, off = (who) => `The last screw comes out and ${who} the grate to the floor. There's a drain behind it, and it's big enough to ${teachVerb('crawl')} into.`;
    sendToZone(z, { type: 'zone_event', refresh: true, message: mine ? off(`${player.handle} lowers`)
      : `The grate shifts, tips and is lifted away from the other side. You could ${teachVerb('crawl')} through the gap.` }, mine ? player.id : undefined);
    if (mine) sendToPlayer(player.id, { type: 'zone_event', refresh: true, message: off('you lower') });
  }
  shutIn(T.OPEN);
  changed();
}
// Back on the wall with its screws in. With nobody there to see an officer do it, this is all there is.
function shutIn(ms) { clearTimeout(shut); shut = setTimeout(() => { if (G.off && !G.officer) screwedBack(); }, ms); shut.unref?.(); }
function screwedBack() {
  clearTimeout(shut); shut = null;
  const officer = G.officer, was = G.off;
  for (const z of sides()) for (const p of working(z)) stop(p, 'Somebody takes hold of the grate from the other side, and you let go of it.');
  G = { ...fresh(), officer };
  if (was) for (const z of sides()) sendToZone(z, { type: 'zone_event', refresh: true, message: 'The grate goes back up against the wall and four screws go in.' });
  changed();
}

/** `unscrew [grate]`, from either side. */
export async function cmdUnscrew(args, raw, player) {
  const g = grateIn(player.current_zone), at = args.join(' ').toLowerCase();
  if (!g || (at && !/grate|drain|screw/.test(at) && !g.name.toLowerCase().includes(at))) return { type: 'error', message: at ? "You can't unscrew that." : "There's nothing here to unscrew." };
  const no = () => {
    if (G.off) return `It's already off the wall. You could ${teachVerb('crawl')} through.`;
    if (player.posture === POSTURE) return "You're already at it. Listen for the stair.";
    if (G.officer && player.current_zone === washZone()) return 'Not with an officer in the room.';
    if (player.combatTargetId || player.pvpTargetId || player.npcCombatTargetId) return "You're too busy fighting.";
    if ((player.posture || 'standing') !== 'standing') return 'Get up first.';
    return null;
  };
  if (no()) return { type: 'output', message: no() };
  // across the room from it, when the server knows where they're stood
  const by = g.flags.drain_grate.by, w = whereIs(player.id);
  if (by && w?.zone === player.current_zone && Array.isArray(w.at) && Math.hypot(w.at[0] - by[0], w.at[1] - by[1]) > T.REACH + 0.8) return { type: 'output', message: "The grate's down at the end of the showers. Go over to it first." };
  const tool = await resolveInventoryItem(player, { tag: 'screw_tool' });
  if (!tool) return { type: 'output', message: "Your thumbnail isn't going to do it. You need a screwdriver, or something filed down to the same shape." };
  if (no()) return { type: 'output', message: no() };   // (somebody else had it off while we looked)
  const now = Date.now(), first = !G.hands.has(player.id), inWash = player.current_zone === washZone();
  G.hands.set(player.id, { item_id: tool.item_id, name: tool.name });
  player.unscrewState = { zone: player.current_zone, at: now, since: now };
  player._doing = { clip: 'scavenge' };   // (down on one knee at it, as the room draws them: plugins/roomstage)
  setPosture(player, POSTURE);
  changed();
  sendToZone(player.current_zone, { type: 'zone_event', message: `${player.handle} kneels down at the grate and starts on a screw.` }, player.id);
  const other = working(sides().find((z) => z !== player.current_zone)).length > 0, left = T.SCREWS - screwsOut();
  const secs = Math.round((T.SCREWS * T.SCREW - G.done) / 1000 / (working(player.current_zone).length + (other ? 1 : 0)));
  return { type: 'output', message: `You get down on one knee and fit the ${tool.name} to a screw. ${left < T.SCREWS ? `${COUNT[left]} to go` : 'All four are tight'}, so it'll take about ${secs > 100 ? `${Math.round(secs / 60)} minutes` : `${Math.max(5, Math.round(secs / 5) * 5)} seconds`}.`
    + (first && inWash ? ' Listen for boots on the stair. If you hear them, get up.' : '') };
}

/** `crawl`: through it, whichever side you're on. */
export async function cmdCrawl(args, raw, player) {
  const from = player.current_zone, g = grateIn(from), to = g?.flags.drain_grate.to;
  if (!g || !getZone(to)) return { type: 'error', message: "There's nothing here to crawl into." };
  if (!G.off) return { type: 'output', message: `The grate's still on. It's held by four screws you could ${teachVerb('unscrew')}, if you had something to do it with.` };
  if (player.combatTargetId || player.pvpTargetId || player.npcCombatTargetId) return { type: 'output', message: "You're too busy fighting." };
  if (G.officer && from === washZone()) return { type: 'output', message: "There's an officer stood next to it." };
  if (player.posture && player.posture !== 'standing') setPosture(player, 'standing');
  const out = from === washZone() && host.inside(player.id);
  player._byDrain = out;                 // (index.js's escape reads it, and says so)
  if (out) G.gone.push(player.handle);
  sendToZone(from, { type: 'zone_event', refresh: true, message: `${player.handle} gets down on the floor and crawls into the drain.` }, player.id);
  // (no broadcast: TELEPORT's own lines are for vanishing and appearing)
  await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: to }, context: {} });
  addDirt(player, 30);
  sendToZone(to, { type: 'zone_event', refresh: true, message: `${player.handle} crawls out of the drain in the wall, soaked to the elbows.` }, player.id);
  const how = from === washZone()
    ? "You go in head first. It's a brick pipe with cold water along the bottom, and it's just wide enough. You come out on your hands and knees in the sewer."
    : 'You crawl up the pipe towards the light and come out on a wet tiled floor, next to a row of showers.';
  return { type: 'move', message: `${how}\n\n${await describeZone(getZone(to), player)}`, zone: to, minimap: getMinimapData(to, 8, player) };
}
/** Somebody's out by it (index.js escape). The count's short, so an officer comes down to see where from. */
export function drainAlarm() {
  noise({ action: 'alarm', state: 'siren', intensity: 0.6 }, 0.6, [washZone()]);
  shutIn(T.OPEN_AFTER);
  hurry(T.ALARM);
}

// ── an officer looks in ─────────────────────────────────────────────────────────────────────────────
// Played as part of his round: `before` he goes along the cells, or on his way back up when there's somebody at it.
export async function lookIn(o, { after = false } = {}) {
  const wash = washZone(), spot = innerRow()?.flags.drain_grate, rest = (ms) => wait(ms * LOCKUP_TUNE.K);
  if (!wash || !spot?.stop || (!washWatched() && !G.off)) return false;
  if (!washWatched()) { screwedBack(); return true; }
  const hear = (message) => sendToZone(wash, { type: 'zone_event', message });
  hear(after ? '<span class="text-yellow">Boots in Holding, and they\'re coming this way.</span>' : '<span class="text-yellow">Boots on the stair. Somebody\'s on the way down.</span>');
  const steps = 4, gap = (after ? T.BOOTS_AFTER : T.BOOTS) / steps;
  for (let i = 0; i < steps; i++) { noise({ action: 'footstep', surface: 'metal', intensity: 0.35 + i * 0.12, foot: i % 2 }, 0.35 + i * 0.12, [wash]); await rest(gap); }
  // in at the door, and what he sees from there is what counts
  G.officer = o.id;
  try {
    const at = working(wash), seen = (getZonePlayers(wash) || []).map((p) => getLivePlayer(p.id) || p).filter((p) => G.hands.has(p.id) && (G.off || p.posture === POSTURE));
    const strays = [], open = G.off, gone = G.gone.length;
    for (const p of getZonePlayers(wash) || []) if (!seen.some((s) => s.id === p.id) && !host.inside(p.id) && await host.stars(p) > 0) strays.push(getLivePlayer(p.id) || p);
    const near = seen.length || open, end = near ? spot.near : spot.stop;
    const ms = walk(o, [spot.door, spot.stop, ...(near ? [spot.near] : [])], { zone: wash, face: face(end, spot.by) });
    send(o, wash);
    tell(`${o.name} comes in from Holding and looks round the wash block.`, wash);
    for (const p of at) stop(p, 'You get up too late.');
    redraw(wash);
    await rest(ms + 300);
    if (seen.length || open) {
      say(o, pick(seen.length ? CAUGHT_LINES : gone ? GONE_LINES : OPEN_LINES), wash);
      for (const p of seen) await caught(o, p);
      await rest(1600);
      doing(o, { clip: 'scavenge' });
      redraw(wash);
      await rest(3200);
      screwedBack();
    } else {
      doing(o, { clip: 'idleLook' });
      redraw(wash);
      if (Math.random() < 0.6) say(o, pick(LOOK_LINES), wash);
      await rest(2200);
    }
    for (const p of strays) await keep(o, p);
    const back = walk(o, [end, spot.stop, spot.door], { zone: wash, face: [0, 1] });
    redraw(wash);
    await rest(back);
  } finally { G.officer = null; }
  tell(`${o.name} goes back out to Holding.`, wash);
  return true;
}
// Found at it. A prisoner loses whatever they were using and gets longer; anybody else has just earned a cell.
async function caught(o, player) {
  const used = G.hands.get(player.id);
  if (used) await dispatchAction({ type: 'REMOVE_ITEM', actor: player, params: { item_id: used.item_id, quantity: 1 } }).catch(() => {});
  if (used) sendToPlayer(player.id, { type: 'output', message: `<span class="text-red">${o.name} takes the ${used.name} off you.</span>` });
  if (!host.inside(player.id)) return keep(o, player, 1);
  const more = await host.more(player);
  if (more) line(player.id, `<span class="text-red">${more.added} on your sentence for the grate. ${more.left} left.</span>`);
}
// Somebody who isn't doing time and ought to be: wanted, or helping
async function keep(o, player, stars = 0) {
  if (stars) await dispatchAction({ type: 'WANTED_RAISE', actor: player, params: { amount: stars, reason: 'helping with an escape' } });
  say(o, pick(FREE_LINES), player.current_zone);
  await dispatchAction({ type: 'ARREST', actor: player });
}

// ── what it says of itself ──────────────────────────────────────────────────────────────────────────
/** `room.pieceState` (sync): how the grate's drawn */
export function grateState(zoneId) {
  const f = zoneId === washZone() && (G.off || screwsOut() || working(zoneId).length) ? innerRow() : null;
  return f ? { [f.id]: { grate: { off: G.off, out: screwsOut(), busy: sides().some((z) => working(z).length > 0) } } } : undefined;
}
/** `furniture.acts` (sync) */
export const grateActs = (f) => (isGrate(f) ? (G.off ? [{ verb: 'crawl', bare: true }] : [{ verb: 'unscrew' }]) : undefined);
/** `furniture.describe` */
export function describeGrate(f) {
  if (!isGrate(f)) return undefined;
  if (G.off) return `It's off the wall and lying on the floor. You could ${teachVerb('crawl')} into the drain behind it.`;
  const n = screwsOut();
  return n ? `${COUNT[n]} of its screws ${n === 1 ? 'is' : 'are'} only pushed in. The rest are tight. You could ${teachVerb('unscrew')} them.` : `All four screws are tight. You could ${teachVerb('unscrew')} them with the right thing.`;
}
/** `zone.describeRoom` */
export function describeDrain(zone) {
  if (!G.off || !sides().includes(zone?.id)) return undefined;
  return `The grate is off the wall and on the floor. You could ${teachVerb('crawl')} through the drain.`;
}
/** `player.appearanceNotes`: somebody down on their knees at it */
export const atTheGrate = ({ target, isSelf }) => (target?.posture === POSTURE ? `${isSelf ? 'You are' : `${target.handle} is`} on one knee at the grate, working at a screw.` : undefined);

export const _test = { get G() { return G; }, reset() { clearTimeout(shut); G = fresh(); }, screwedBack, lift, working, POSTURE, innerRow, sides, LOOK_LINES, CAUGHT_LINES, OPEN_LINES, GONE_LINES, FREE_LINES };
