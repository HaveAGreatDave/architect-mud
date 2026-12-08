// plugins/strippers/index.js
//
// Strip club — tip-driven dancers whose show escalates with the money on the
// rail, plus the VIP door that a big spender earns for a day.
//
// Model (per the design decisions on file):
//   • "Shared stage heat" — every tip from anyone in the room feeds one decaying
//     heat pool per dancer. Heat drives how many clothing layers are currently
//     peeled (engine's npc._clothingPeeled, read by the examine "wearing" line)
//     and how graphic her dance lines get. At 500 heat she's down to nothing.
//     Heat cools over time, so the show winds back down when the tips stop.
//   • VIP is per-player — once a single player has tipped 1000 total, they get a
//     24h pass (a player Flag) that the viplock door reads. MIS (sex) is allowed
//     in the VIP room and refused in the main room; that gate lives in the mis
//     plugin, driven by the dancer's flags.mis_requires_zone_flag + the room flag.
//
// A dancer is any NPC with flags.stripper=true and an ordered flags.clothing_layers
// (outermost → innermost). Nudity and explicit dance text are shown only to
// players who have opted into MIS (the maturity slider); everyone else sees the
// tamer version of the same beat.

import { getZone, getZoneNpcs, getZonePlayers, getMinimapData, world, streetExitFrom, isStreetLanding, moveNpcToZone } from '../../server/engine/world.js';
import { sendToPlayer, sendToZone, getBroadcast } from '../../server/engine/messaging.js';
import { isMisActive } from '../../server/engine/mis.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { getFlag, setFlag } from '../../server/engine/flags.js';
import { schedule } from '../../server/engine/scheduler.js';
import { registerLockType } from '../../server/engine/locks.js';
import { resolve as siftResolve } from '../../server/engine/sift.js';
import { on, emit } from '../../server/engine/events.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { describeZone } from '../../server/engine/commands/describe.js';
import { pick } from '../../server/engine/util.js';
import { peopleChanged, tipped, clubNightIn, clubLineup } from '../roomstage/index.js';
import { wornLayers } from '../../client/shared/work-wear.js';
import { billsFor, tipHow, fanHeat, favouriteOf } from '../../client/shared/tip-bills.js';

// ── Tunables ──────────────────────────────────────────────────────────────────
const NAKED_AT       = 500;              // heat at which every layer is off + graphic
const VIP_AT         = 1000;             // per-player total tipped that earns a VIP pass
const VIP_MS         = 24 * 60 * 60_000; // pass duration
const DECAY_PER_TICK = 4;                // heat bled off each 15s tick when idle (16 a minute)
const REDRESS_GRACE  = 8;                // ticks (~2 min) with no new tip before a dancer starts covering back up
const REDRESS_EVERY  = 4;                // and after that, one layer back on every this many ticks (~1 min)
const DANCE_CHANCE   = 0.55;             // per dancer per tick, chance to emit a line
const VIP_FLAG       = 'stripclub_vip_until'; // player Flag holding the pass expiry (ms)
const MIS_ZONE_FLAG  = 'mis_ok';         // zone flag that VIP rooms carry (matches NPC gate)
const PUNTER_TIP     = 0.15;             // per dancer per tick, chance a punter NPC in the room holds up a note

// ── Runtime state (ephemeral — resets on restart; the VIP pass persists in a Flag) ──
const heat       = new Map(); // npcId -> current shared heat
const playerTips = new Map(); // playerId -> lifetime credits tipped (this process)
const idleTicks  = new Map(); // npcId -> consecutive ticks since the last tip (drives re-dress)

const isStripper = (npc) => !!npc?.flags?.stripper && !npc._dead;
// what she has on now: the costume on shift, her own clothes off it (client/shared/work-wear.js)
const layersOf   = (npc) => wornLayers(npc) || [];
// The show only happens on a club floor. A dancer who's wandered off-shift out into
// the city (an exterior tile) never performs — no poles on the street.
const isVenueZone = (zone) => !!(zone?.flags?.is_interior || zone?.flags?.is_building);

// How many outer layers should be off at a given heat. Scales with the outfit so
// a two-piece and a five-piece both end fully bare exactly at NAKED_AT.
function peeledForHeat(npc, h) {
  const n = layersOf(npc).length;
  if (!n) return 0;
  if (h >= NAKED_AT) return n;
  return Math.min(n, Math.floor((n * h) / NAKED_AT));
}

// Current show tier from heat: 0 tame → 4 graphic.
function tierForHeat(h) {
  if (h >= NAKED_AT) return 4;
  if (h >= 300) return 3;
  if (h >= 150) return 2;
  if (h >= 50)  return 1;
  return 0;
}

// Send a room line, but show the explicit version only to MIS-opted-in players.
function tieredZoneLine(zoneId, tame, graphic, except = null) {
  for (const p of getZonePlayers(zoneId)) {
    if (p.id === except) continue;
    sendToPlayer(p.id, { type: 'zone_event', message: (graphic && isMisActive(p)) ? graphic : tame });
  }
}

// ── Dance lines ────────────────────────────────────────────────────────────────
// index by tier (0-4). Tier 4 is the MIS-only graphic pool; non-MIS viewers fall
// back to tier 3 (see danceTick).
const DANCE = {
  0: (n) => pick([
    `${n} sways at the pole, working the room with a bored, practised smile.`,
    `${n} rolls a slow circuit of the stage, sizing up the crowd like inventory.`,
    `${n} traces a hand down the pole and lets the beat carry them.`,
    `${n} walks the edge of the stage heel to toe, not looking at anyone yet.`,
    `${n} spins once round the pole on one hand and lands like it was nothing.`,
    `${n} stretches against the pole, slow, as if the shift hasn't started.`,
    `${n} counts the room under her lashes and starts on the side with the money.`,
  ]),
  1: (n) => pick([
    `${n} hooks a leg around the pole and leans back, all promise.`,
    `${n} pops a strap loose and grins at whoever's watching hardest.`,
    `${n} dips low, drags it out, and rises like it cost you something.`,
    `${n} climbs halfway up the pole and hangs there upside down, hair to the floor.`,
    `${n} slides a glove off a finger at a time and throws it at the rail.`,
    `${n} kneels at the lip of the stage and rolls her shoulders to the bass.`,
    `${n} spins down the pole in a slow corkscrew and finishes in a split.`,
  ]),
  2: (n) => pick([
    `${n} peels the show open a little further, hips telling their own story.`,
    `${n} works the rail up close, close enough to feel the bass in your teeth.`,
    `${n} arches against the pole, skin catching the red light.`,
    `${n} lies back on the stage, heels up on the pole, and walks them down it.`,
    `${n} crawls along the rail, stopping in front of whoever's holding a note.`,
    `${n} hangs off the pole by her knees and lets the top come loose on the way down.`,
    `${n} sits on the edge of the stage and leans back on her hands, taking her time.`,
  ]),
  3: (n) => pick([
    `${n} moves like the whole room owes them money and is about to pay.`,
    `${n} leaves almost nothing to the imagination and knows exactly what it's worth.`,
    `${n} grinds slow against the pole, eyes daring the rail to keep up.`,
    `${n} drops into a slow split at the rail and stays there, smiling.`,
    `${n} climbs to the top of the pole and slides the whole way down, bare-backed against the chrome.`,
    `${n} turns her back to the room and rolls her hips, looking over her shoulder.`,
    `${n} picks a man at the rail and dances only for him until his ears go red.`,
  ]),
  4: (n) => pick([
    `${n} dances bare and unhurried, every motion an open, filthy invitation.`,
    `${n} owns the pole naked as the day, grinding shameless into the red glow.`,
    `${n} puts the whole graphic show on display, slick with sweat and spotlight.`,
    `${n} hangs off the pole by her knees, naked, and lets the room look.`,
    `${n} rolls onto her back at the rail and opens her knees to the punters, grinning.`,
    `${n} grinds down the pole to the floor, nothing on but her heels.`,
    `${n} crawls bare along the rail, collecting notes in her teeth.`,
  ]),
};

// How the money reaches her, by tipHow (client/shared/tip-bills.js): [what you see, the room's tame line, its
// graphic line]. `notes` is the money said as paper ("a fifty", "five hundreds").
const NOTE_WORD = { 5: 'five', 10: 'ten', 20: 'twenty', 50: 'fifty', 100: 'hundred' };
function notesSaid(amount) {
  const bills = billsFor(amount), by = new Map();
  for (const b of bills) by.set(b.v, (by.get(b.v) || 0) + 1);
  const NUM = ['', 'a', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
  const parts = [...by].map(([v, k]) => k === 1 ? `a ${NOTE_WORD[v]}` : `${NUM[k] || k} ${NOTE_WORD[v]}s`);
  if (!parts.length) return `${amount}₵ in coins`;
  return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
}
const TIP_WAYS = {
  floor: [
    (n, m) => `You toss ${m} onto the stage. ${n} turns her back to you, bends right over from the hips with her legs straight, and picks ${/^a /.test(m) ? 'it' : 'them'} up, looking back at you between her knees.`,
    (p, n, m) => `${p} tosses ${m} onto the stage, and ${n} bends over slowly to pick it up, taking her time about it.`,
    (p, n, m) => `${p} tosses ${m} onto the stage. ${n} bends over for it with her back to the rail, knees locked, and gives the room a long look at everything while she gathers it up.`,
  ],
  hip: [
    (n, m) => `${n} crouches at the rail and hooks a thumb in the side of her panties for you. You tuck ${m} in, and she lets the elastic snap back.`,
    (p, n, m) => `${n} crouches at the rail and ${p} tucks ${m} into the side of her panties.`,
    (p, n, m) => `${n} crouches at the rail with her knees open and pulls her panties out from her hip, and ${p} tucks ${m} in against her skin.`,
  ],
  chest: [
    (n, m) => `${n} kneels at the rail, leans down to you and squeezes her breasts together. You fold ${m} in between them, and she presses them shut on it with a slow smile.`,
    (p, n, m) => `${n} leans down over the rail and ${p} tucks ${m} into her cleavage.`,
    (p, n, m) => `${n} kneels at the rail, pushes her breasts together for ${p}, and lets ${p} slide ${m} down between them before she squeezes it in tight.`,
  ],
};
const TIP_THANKS = {
  low:  (n) => pick([`${n}: "Mm. Keep 'em coming, sweetheart."`, `${n} tucks it away without missing a beat. "That all?"`]),
  mid:  (n) => pick([`${n}: "Now you're talking. Stay on the rail."`, `${n} rewards you with a slow, deliberate roll of the hips.`]),
  high: (n) => pick([`${n}: "Big spender. I remember faces like yours."`, `${n} leans right into you, breath warm. "You've got my attention."`]),
};

// Playing to one player: her favourite (client/shared/tip-bills.js favouriteOf), told only to them, by how much
// they've put on her. [tame, graphic] at each step of k; the graphic only with MIS on.
const FAN_PICKED = [
  (n) => `${n} looks at you properly for the first time.`,
  (n) => `${n} clocks you, and doesn't look away this time.`,
];
const FAN_PLAY = [
  [0.2, [(n) => `${n} keeps finding your eye between turns.`, (n) => `${n} smiles at you over her shoulder.`, (n) => `${n} winks at you on the way round the pole.`],
        [(n) => `${n} keeps finding your eye, and runs her tongue over her lip when she does.`]],
  [0.5, [(n) => `${n} works your end of the stage and stays there.`, (n) => `${n} dances to you and nobody else for a whole song.`, (n) => `${n} crouches at the rail right in front of you and holds your eye.`],
        [(n) => `${n} works your end of the stage, slow, her hands following where your eyes go.`, (n) => `${n} crouches at the rail in front of you, knees apart, and doesn't hurry.`]],
  [0.8, [(n) => `${n} comes down onto her knees at the rail, close enough to touch, and leans in to your ear: "Don't go anywhere."`, (n) => `${n} ignores the rest of the rail. She's dancing for you now, and everyone can see it.`, (n) => `${n} crawls to the edge in front of you and rests her chin on her hands, watching you watch her.`],
        [(n) => `${n} kneels at the rail in front of you and arches back until her hair touches the stage, giving you all of it.`, (n) => `${n} lies back at the edge right in front of you, legs up the pole, and looks at you upside down.`]],
];
function fanLine(npc, zoneId) {
  const fav = favouriteOf(npc._fans);
  if (!fav) { npc._fans?.clear(); return; }
  const p = getZonePlayers(zoneId).find((q) => q.id === fav.id);
  if (!p) return;
  const step = [...FAN_PLAY].reverse().find(([k]) => fav.k >= k);
  if (!step || Math.random() > 0.35 + 0.4 * fav.k) return;
  const [, tame, graphic] = step;
  sendToPlayer(p.id, { type: 'zone_event', message: (isMisActive(p) && fav.k >= 0.5 ? pick(graphic) : pick(tame))(npc.name) });
}

// ── Tip verb ─────────────────────────────────────────────────────────────────
// tip <dancer> <credits>   (also accepts "tip <credits> <dancer>")
async function cmdTip(args, raw, player, broadcast) {
  const rest = raw.replace(/^tip\s*/i, '').trim();
  if (!rest) return { type: 'error', message: 'Tip who, and how much? Try: tip <dancer> <credits>.' };

  const amtMatch = rest.match(/\b(\d+)\b/);
  if (!amtMatch) return { type: 'error', message: 'Tip how much? Try: tip <dancer> <credits>.' };
  const amount = parseInt(amtMatch[1], 10);
  const nameStr = (rest.slice(0, amtMatch.index) + rest.slice(amtMatch.index + amtMatch[1].length)).trim();
  if (!nameStr) return { type: 'error', message: 'Tip who? Try: tip <dancer> <credits>.' };
  if (amount <= 0) return { type: 'error', message: "That's not a tip." };

  const dancers = getZoneNpcs(player.current_zone).filter(isStripper);
  if (!dancers.length) return { type: 'error', message: "There's nobody here working the rail." };

  const r = siftResolve(nameStr, dancers);
  if (r.type === 'none') return { type: 'error', message: `There's no "${nameStr}" dancing here.` };
  if (r.type === 'ambiguous') return { type: 'error', message: 'Which dancer? Be more specific.' };
  const npc = r.candidate;

  if (!(await adjustCredits(player, -amount, undefined, 'strippers:tip'))) {
    return { type: 'error', message: "You can't cover that. Check your credits." };
  }

  const zoneId = player.current_zone;

  // Shared stage heat → peel layers as thresholds are crossed.
  const h = (heat.get(npc.id) || 0) + amount;
  heat.set(npc.id, h);
  idleTicks.set(npc.id, 0); // fresh money on the rail — the show is on, cancel any wind-down
  // and your own money on her, which decides who she plays to (client/shared/tip-bills.js favouriteOf)
  const fans = npc._fans || (npc._fans = new Map()), was = favouriteOf(fans), nowMs = Date.now();
  fans.set(player.id, { h: fanHeat(fans.get(player.id), nowMs) + amount, at: nowMs });
  const fav = favouriteOf(fans, nowMs), mine = fav?.id === player.id ? fav.k : 0;
  const layers = layersOf(npc);
  const before = npc._clothingPeeled || 0;
  const after = peeledForHeat(npc, h);
  if (after > before) {
    for (let i = before; i < after && i < layers.length; i++) {
      const g = layers[i];
      tieredZoneLine(zoneId,
        `${npc.name} slips off ${g}, playing to the rail.`,
        `${npc.name} peels ${g} off slow, eyes locked on the money, and lets it drop.`);
    }
    npc._clothingPeeled = after;
    peopleChanged(zoneId);   // the Room Stage dances her hotter (plugins/roomstage peopleIn)
    if (after >= layers.length && layers.length) {
      tieredZoneLine(zoneId,
        `${npc.name} is down to nothing now, dancing bold as brass.`,
        `${npc.name} is completely naked now, putting the whole graphic show on full, filthy display.`);
    }
  }

  // Per-player lifetime tips → 24h VIP pass at the threshold.
  const total = (playerTips.get(player.id) || 0) + amount;
  playerTips.set(player.id, total);
  if (total >= VIP_AT) {
    const until = Number(await getFlag('player', VIP_FLAG, player)) || 0;
    if (until < Date.now()) {
      await setFlag('player', VIP_FLAG, String(Date.now() + VIP_MS), player);
      sendToPlayer(player.id, { type: 'output',
        message: `${npc.name} leans in close, voice low: "You've earned the red room, sweetheart: it's yours for the day. Follow the light."` });
    }
  }

  // In the Room Stage she comes down to the rail for it, turned to whoever gave it, and takes it the way the money
  // says: off the stage floor, in at her hip, or in her cleavage (plugins/roomstage tipped, client/shared/tip-bills.js)
  const bare = layers.length > 0 && (npc._clothingPeeled || 0) >= layers.length;
  const how = tipHow(amount, bare), notes = notesSaid(amount), way = TIP_WAYS[how];
  tipped(zoneId, npc, { id: player.id }, { how, amount });

  // Tell the room someone's tipping (actor gets their own line back).
  tieredZoneLine(zoneId, way[1](player.handle, npc.name, notes), way[2](player.handle, npc.name, notes), player.id);

  // thanked by what you've put on her yourself, and told when you've just become the one she's dancing for
  const thanks = mine >= 0.6 ? TIP_THANKS.high(npc.name) : mine >= 0.2 ? TIP_THANKS.mid(npc.name) : TIP_THANKS.low(npc.name);
  const picked = mine && was?.id !== player.id ? ` ${pick(FAN_PICKED)(npc.name)}` : '';
  return { type: 'output', message: `${way[0](npc.name, notes)} (${amount}₵) ${thanks}${picked}`, tip_bills: { to: npc.id, amount, how } };
}

// Any NON-stripper NPC that's somehow undressed (_clothingPeeled > 0) re-dresses
// on the same cadence as the dancers — after REDRESS_GRACE idle ticks, one layer
// back on per tick until covered — but with neutral narration (no show, no heat,
// no MIS-gated graphic). Nothing peels a plain NPC today; this is the shared
// "cover back up" procedure for whatever future mechanic leaves one undressed.
function redressPlainNpc(npc, zoneId) {
  const layers = layersOf(npc);
  const peeledNow = npc._clothingPeeled || 0;
  if (peeledNow <= 0 || !layers.length) { idleTicks.delete(npc.id); return; }
  const idle = (idleTicks.get(npc.id) || 0) + 1;
  idleTicks.set(npc.id, idle);
  if (idle < REDRESS_GRACE) return;
  const newPeeled = peeledNow - 1;
  npc._clothingPeeled = newPeeled;
  peopleChanged(zoneId);
  if (newPeeled === 0) {
    idleTicks.delete(npc.id);
    sendToZone(zoneId, { type: 'zone_event', message: `${npc.name} pulls their clothes back on and straightens up.` });
  } else {
    sendToZone(zoneId, { type: 'zone_event', message: `${npc.name} pulls ${layers[newPeeled]} back on.` });
  }
}

// A punter NPC tipping: somebody in the room who doesn't work there holds up a note and she comes down to the rail
// for it. It's for the look of the room (plugins/roomstage tipped), so it adds no heat; only players' money peels.
const PUNTER_LINES = [
  (p, d) => `${p} holds a note up over the rail, and ${d} comes down for it.`,
  (p, d) => `${p} waves a bill at ${d}, who takes it with a wink.`,
  (p, d) => `${d} crouches at the rail and plucks a note out of ${p}'s fingers.`,
];
function punterTip(zoneId, dancer) {
  const punters = getZoneNpcs(zoneId).filter((n) => !n.flags?.stripper && !n.flags?.bouncer && !n._dead && !n._combatTargetId
    && n.work_zone_id !== zoneId && n.posture !== 'lying' && !n._ai?.homeSleeping);
  if (!punters.length) return;
  const p = pick(punters);
  tipped(zoneId, dancer, { id: p.id, npc: p }, { how: pick(['floor', 'floor', 'hip', 'chest']) });
  sendToZone(zoneId, { type: 'zone_event', message: pick(PUNTER_LINES)(p.name, dancer.name) });
}

// ── The night's turns (client/shared/club-rota.js) ─────────────────────────────
// A club with a rota stops for an interval each time a shift comes on: the house lights come up and the
// dancers climb down. After it, each new set moves them round the stages. Each change is said once, and the
// Room Stage is told so its lights and poles follow (plugins/roomstage peopleIn, clubOf).
const nightSeen = new Map();
const LIGHTS_UP = [
  'The music drops to something you can talk over and the house lights come up. The girls climb down off the stages for the interval.',
  'The strobes stop. The house lights come up, plain and a bit unkind, and the stages empty for the change of shift.',
  'The DJ fades the track out and brings the lights up. Interval: the girls going off wave on their way through the beads.',
];
const LIGHTS_DOWN = [
  'The house lights go down and the bass comes back up.',
  'The lights drop, the strobes start and the music comes back loud.',
];
function lineupLine(rows) {
  const by = new Map();
  for (const r of rows) by.set(r.piece, [...(by.get(r.piece) || []), r.npc.name]);
  const parts = [...by].map(([piece, names]) => names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} share ${piece}` : `${names[0]} takes ${piece}`);
  return parts.length ? parts.slice(0, -1).join(', ') + (parts.length > 1 ? ', and ' : '') + parts[parts.length - 1] + '.' : '';
}
async function clubTurn(zoneId) {
  const night = clubNightIn(zoneId);
  if (!night) return null;
  const sig = night.shut ? 'shut' : night.house ? 'house' : 'set' + night.set;
  const was = nightSeen.get(zoneId);
  nightSeen.set(zoneId, sig);
  if (was === undefined || was === sig) return night;
  peopleChanged(zoneId);
  if (sig === 'house') sendToZone(zoneId, { type: 'zone_event', message: pick(LIGHTS_UP) });
  else if (!night.shut) {
    const line = lineupLine(await clubLineup(zoneId));
    sendToZone(zoneId, { type: 'zone_event', message: was === 'house' ? `${pick(LIGHTS_DOWN)} ${line}`.trim() : line ? `The set changes. ${line}` : 'The set changes.' });
  }
  return night;
}

// ── Tick: dancers dance, heat cools, and any undressed NPC re-dresses ───────────
function stripperTick() {
  for (const [zoneId, zone] of world.zones) {
    if (!zone.players || zone.players.size === 0) continue;
    // through the interval nobody dances or takes a tip; the turn itself is said by clubTurn
    const night = clubNightIn(zoneId);
    if (night) clubTurn(zoneId).catch(() => {});
    const interval = !!night?.house;
    for (const npc of getZoneNpcs(zoneId)) {
      if (npc.flags?.consort) continue; // a consort's undress/redress belongs to the consort plugin, not the club
      if (npc._combatTargetId || npc.posture === 'lying' || npc._ai?.homeSleeping) continue;
      // Force-stripped by the MIS `strip` verb: hold them fully bare and skip both
      // the dancer show and the plain-NPC re-dress, so a strip actually sticks.
      if (npc._forcedNude) { npc._clothingPeeled = layersOf(npc).length; continue; }
      if (!isStripper(npc)) { redressPlainNpc(npc, zoneId); continue; }

      // Cool the stage, and once the tips dry up, smartly cover back up. The
      // signal that the show's over is the money stopping: after REDRESS_GRACE
      // ticks with no new tip, the dancer commits to re-dressing — one layer every
      // REDRESS_EVERY ticks, innermost-off first back on, each layer narrated — until fully
      // dressed. Between tips (inside the grace window) she HOLDS what the crowd
      // paid for rather than dressing and undressing on every short lull.
      const layers = layersOf(npc);
      const n = layers.length;
      const peeledNow = npc._clothingPeeled || 0;
      const idle = (idleTicks.get(npc.id) || 0) + 1;
      idleTicks.set(npc.id, idle);

      if (peeledNow > 0 && idle >= REDRESS_GRACE && (idle - REDRESS_GRACE) % REDRESS_EVERY === 0 && n) {
        const newPeeled = peeledNow - 1;
        heat.set(npc.id, Math.floor((NAKED_AT * newPeeled) / n)); // keep the dance tier coherent with the cover-up
        npc._clothingPeeled = newPeeled;
        peopleChanged(zoneId);
        if (newPeeled === 0) {
          sendToZone(zoneId, { type: 'zone_event', message: `${npc.name} pulls their outfit back together. A shift's a shift.` });
        } else {
          const g = layers[newPeeled]; // the garment going back on this tick
          tieredZoneLine(zoneId,
            `${npc.name} slips ${g} back on, the show winding down.`,
            `${npc.name} slides ${g} back over slick skin, the show winding down.`);
        }
      } else {
        const h0 = heat.get(npc.id) || 0;
        if (h0 > 0) heat.set(npc.id, Math.max(0, h0 - DECAY_PER_TICK)); // ease the tier, hold the exposure
      }

      // Dance to the current tier — only on the club floor. Non-MIS viewers never see
      // the graphic pool. Off the floor (out in the city) a dancer never performs.
      if (interval) continue;
      if (isVenueZone(zone)) fanLine(npc, zoneId);
      if (isVenueZone(zone) && Math.random() < DANCE_CHANCE) {
        const tier = tierForHeat(heat.get(npc.id) || 0);
        tieredZoneLine(zoneId,
          DANCE[Math.min(tier, 3)](npc.name),
          DANCE[tier](npc.name));
      } else if (isVenueZone(zone) && Math.random() < PUNTER_TIP) punterTip(zoneId, npc);
    }
  }
}
schedule('15s', stripperTick);

// ── VIP lock ───────────────────────────────────────────────────────────────────
// A door tagged { 'lock:viplock': {} } opens only for a player holding an active
// VIP pass (earned by tipping VIP_AT total). Not hackable — the pass is the key.
registerLockType('viplock', {
  tagType: 'lock:viplock',
  kitTag:  'lockkit:viplock',
  defaults: {
    messages: {
      lock:   'The red light over the door steadies. VIP is sealed.',
      unlock: 'The red light blinks to green. The VIP door releases.',
      denied: 'The bouncer plants a hand on your chest. "VIP only. Tip your way in."',
    },
  },
  authFn: async (lockTag, door, player) => {
    const until = Number(await getFlag('player', VIP_FLAG, player)) || 0;
    return until > Date.now();
  },
});

// ── Bouncer ──────────────────────────────────────────────────────────────────
// A bouncer NPC (flags.bouncer=true, optional flags.bouncer_eject_zone) enforces
// the one house rule on the club floor: hands off the dancers. He doesn't care
// what happens behind the VIP door — a room carrying the mis_ok flag is exempt —
// but a paw on a dancer anywhere else earns one terse warning, then the street.
//
// Detection rides the mis plugin's `mis.npc_act` event (fired whenever a player
// puts hands on ANY npc). We only act when: the target is a dancer, the room is
// NOT a VIP/mis_ok room, and a live bouncer is actually standing there.
const BOUNCER_WARN_LIMIT = 1;                 // free warnings before the toss
const bouncerStrikes = new Map();             // playerId -> offences this visit (ephemeral)

const BOUNCER_WARN = [
  (b) => `${b.name} clamps a hand on your shoulder like a car door. "Hands off. No touching on the floor." He doesn't blink. "Do it again and you're gone."`,
  (b) => `${b.name} steps between you and the rail before you've finished reaching. "We don't do that out here. Look, tip, leave it at that."`,
  (b) => `${b.name} peels your hand away without heat, the way you'd move a chair. "No touching. That's the whole rule. Next time you're out."`,
];
const BOUNCER_WARN_ROOM = (b, who) => `${b.name} materialises out of nowhere and puts ${who} back at arm's length from the dancer.`;
const BOUNCER_EJECT = [
  (b) => `${b.name} doesn't say much this time. A fistful of collar, your feet barely touching, and the noise of the club drops away behind a slamming door. "Told you. No touching."`,
  (b) => `${b.name} lifts you clean off the floor and walks you out mid-protest. Cold air, wet pavement, the door already shut. "Come back when you've learned some manners."`,
];
const BOUNCER_EJECT_ROOM = (b, who) => `${b.name} hauls ${who} off their feet and carries them bodily to the door.`;
const pickB = (arr) => arr[Math.floor(Math.random() * arr.length)];

// Where the bouncer puts you. The prose above promises "cold air, wet pavement" and
// a door already shut, so the destination has to be the STREET — this used to take
// the first exit off the club floor, which is just as likely to be the VIP room, the
// office or a cupboard, and could be a facade tile (which forwards you into the
// building next door — see streetExitFrom in server/engine/world.js).
//
// An authored `bouncer_eject_zone` still wins, because a club with a specific alley
// out the back should use it — but it's validated the same way, so a hand-authored
// facade or interior can't strand someone indoors either.
function fallbackEjectZone(zoneId) {
  return streetExitFrom(zoneId);
}

// An authored destination is honoured only if a player can actually stand there —
// same predicate the search uses, so the two can't disagree.
const ejectableZone = (zoneId) => (zoneId && isStreetLanding(zoneId) ? zoneId : null);

async function bouncerEject(player, bouncer, zoneId) {
  const dest = ejectableZone(bouncer.flags?.bouncer_eject_zone) || fallbackEjectZone(zoneId);
  const bc = getBroadcast();
  bc?.(zoneId, { type: 'zone_event', message: BOUNCER_EJECT_ROOM(bouncer, player.handle) }, player.id);
  if (dest) {
    await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: dest }, context: { broadcast: bc } });
    const zone = getZone(dest);
    if (zone) sendToPlayer(player.id, { type: 'move', message: await describeZone(zone, player), zone: dest, minimap: getMinimapData(dest, 8, player) });
  }
  sendToPlayer(player.id, { type: 'output', message: pickB(BOUNCER_EJECT)(bouncer) });
}

on('mis.npc_act', async ({ player, npc, zoneId }) => {
  if (!player?.id || !npc?.flags?.stripper) return;   // only hands-on-a-dancer
  if (getZone(zoneId)?.flags?.mis_ok) return;          // VIP room: not his problem
  const bouncer = getZoneNpcs(zoneId).find(n => n.flags?.bouncer && !n._dead);
  if (!bouncer) return;                                // nobody working the door

  const strikes = (bouncerStrikes.get(player.id) || 0) + 1;
  if (strikes <= BOUNCER_WARN_LIMIT) {
    bouncerStrikes.set(player.id, strikes);
    const bc = getBroadcast();
    bc?.(zoneId, { type: 'zone_event', message: BOUNCER_WARN_ROOM(bouncer, player.handle) }, player.id);
    sendToPlayer(player.id, { type: 'output', message: pickB(BOUNCER_WARN)(bouncer) });
  } else {
    bouncerStrikes.delete(player.id);
    await bouncerEject(player, bouncer, zoneId).catch(e => console.error('[strippers] bouncer eject:', e.message));
  }
});

// Wipe a player's strike count when they leave (or re-enter) — every visit to the
// floor is a clean slate, so one warning always precedes a toss.
on('zone.entered', ({ actor }) => { if (actor?.id) bouncerStrikes.delete(actor.id); });

// ── Private dance ────────────────────────────────────────────────────────────
// lapdance <dancer>: a dance for one, in the VIP room. Needs the pass the rail earns. Said on the
// floor, the dancer takes you through the curtain; said in the VIP, she comes in off the floor next
// door. Four beats ten seconds apart, a layer off each beat until she's bare, then she goes back to
// work and the tick dresses her as it dresses anybody (REDRESS_GRACE). Graphic lines are MIS-only.
const LAP_PRICE = 150;
const LAP_BEAT_MS = 10_000;
const lapBusy = new Map(); // npcId -> playerId while a private dance runs

// The routines a private dance is drawn from, never the same one twice running for the same punter. Each is four
// beats of [tame, graphic]; the graphic line is MIS-only.
const LAP_ROUTINES = [
  { name: 'the house special', beats: [
    [(n) => `${n} pushes you down onto the couch by the shoulder and steps back to look at you.`,
     (n) => `${n} pushes you down onto the couch and stands between your knees, taking her time.`],
    [(n) => `${n} dances close, a hand on the back of the couch either side of your head.`,
     (n) => `${n} straddles you and rolls slowly against you to the bass coming through the wall.`],
    [(n) => `${n} turns round and sways, close enough that you can smell her perfume.`,
     (n) => `${n} grinds back into your lap, bare skin under the red light, and laughs when you hold your breath.`],
    [(n) => `${n} finishes with a slow turn and a wink. "That's your song, sweetheart."`,
     (n) => `${n} finishes pressed against you, then gets up slowly. "That's your song, sweetheart. Come back soon."`],
  ] },
  { name: 'the slow one', beats: [
    [(n) => `${n} puts on something slow and sits on the arm of the couch. "No rush."`,
     (n) => `${n} puts on something slow and sits across your knees. "No rush."`],
    [(n) => `${n} sways in front of you with her eyes half shut.`,
     (n) => `${n} sways in your lap with her eyes half shut, barely moving.`],
    [(n) => `${n} leans in until her hair falls round your face.`,
     (n) => `${n} leans in until her hair falls round your face, skin warm against yours.`],
    [(n) => `${n} stops when the song does and pats your cheek. "Breathe."`,
     (n) => `${n} stays where she is for a beat after the song stops. "Breathe, sweetheart."`],
  ] },
  { name: 'the chair', beats: [
    [(n) => `${n} drags a chair in, turns it round and sits on it backwards, facing you.`,
     (n) => `${n} drags a chair in, sits on it backwards and hooks her heels on your knees.`],
    [(n) => `${n} leans the chair back on two legs and rolls her shoulders at you.`,
     (n) => `${n} leans the chair back on two legs, arching until you can see everything.`],
    [(n) => `${n} stands, puts a foot up on the chair and runs a hand up her leg.`,
     (n) => `${n} puts a foot up on your knee and runs your hand up her leg for you.`],
    [(n) => `${n} kicks the chair back against the wall. "Never liked that chair."`,
     (n) => `${n} kicks the chair away and drops into your lap for the last bar. "Never liked that chair."`],
  ] },
  { name: 'the tease', beats: [
    [(n) => `${n} reaches for a strap, stops, and wags a finger at you.`,
     (n) => `${n} reaches for a strap, stops, and makes you ask.`],
    [(n) => `${n} dances just out of reach and smiles every time you lean forward.`,
     (n) => `${n} dances just out of reach, then closes it all at once.`],
    [(n) => `${n} sits on the coffee table, knees together, and opens them slowly.`,
     (n) => `${n} sits on the coffee table facing you and opens her knees slowly.`],
    [(n) => `${n} blows you a kiss from the curtain. "Next time, maybe."`,
     (n) => `${n} leans down, kisses your ear, and walks off. "Next time, I'll go slower."`],
  ] },
  { name: 'the cowgirl', beats: [
    [(n) => `${n} turns up in a hat she found somewhere and tips it at you.`,
     (n) => `${n} turns up in a hat and nothing much else and tips it at you.`],
    [(n) => `${n} swings a leg over and rides the beat, one hand in the air.`,
     (n) => `${n} swings a leg over your lap and rides the beat, one hand in the air.`],
    [(n) => `${n} puts the hat on your head and keeps going.`,
     (n) => `${n} puts the hat on your head and grinds slow until it falls off.`],
    [(n) => `${n} takes the hat back. "Yee-haw, I suppose."`,
     (n) => `${n} takes the hat back and climbs off. "Yee-haw, I suppose."`],
  ] },
  { name: 'the floor show', beats: [
    [(n) => `${n} lies down on the rug in front of the couch and stretches like a cat.`,
     (n) => `${n} lies down on the rug at your feet and stretches, arching off the floor.`],
    [(n) => `${n} rolls onto her front and kicks her heels in the air.`,
     (n) => `${n} rolls onto her front and looks back at you over her shoulder.`],
    [(n) => `${n} crawls up the couch towards you, slow.`,
     (n) => `${n} crawls up the couch and up you, slow, all the way.`],
    [(n) => `${n} sits back on her heels and laughs. "Floor's sticky. Worth it?"`,
     (n) => `${n} sits back on your knees and laughs. "Floor's sticky. Worth it?"`],
  ] },
  { name: 'the mirror', beats: [
    [(n) => `${n} turns you to face the mirror wall and dances behind you.`,
     (n) => `${n} turns you to face the mirror wall and dances behind you, pressed close.`],
    [(n) => `${n} watches you in the mirror while her hands go over your shoulders.`,
     (n) => `${n} watches you watch her in the mirror, hands sliding down your chest.`],
    [(n) => `${n} comes round in front and blocks the mirror on purpose.`,
     (n) => `${n} comes round in front, bare in the red light, and blocks the mirror on purpose.`],
    [(n) => `${n} fixes her hair in the mirror when it's over. "You looked nervous."`,
     (n) => `${n} fixes her hair in the mirror, still in your lap. "You looked nervous."`],
  ] },
  { name: 'the dominatrix', beats: [
    [(n) => `${n} points at the couch and you're sitting on it before you've decided to.`,
     (n) => `${n} points at the couch. "Hands flat on the cushions. They stay there."`],
    [(n) => `${n} puts a heel on the cushion between your knees and leans on it.`,
     (n) => `${n} puts a heel on the cushion between your knees and leans down over you.`],
    [(n) => `${n} circles the couch, trailing a finger along your shoulders.`,
     (n) => `${n} straddles you and checks your hands are still flat. They are.`],
    [(n) => `${n} pats your cheek. "Good. You can move now."`,
     (n) => `${n} gets up and pats your cheek. "Good. You can move now."`],
  ] },
  { name: 'the champagne', beats: [
    [(n) => `${n} brings in two flutes of something fizzy and hands you one.`,
     (n) => `${n} brings in two flutes and drinks hers sitting on your knee.`],
    [(n) => `${n} dances with the glass held high and doesn't spill a drop.`,
     (n) => `${n} tips a little down her own throat and lets it run.`],
    [(n) => `${n} clinks your glass mid-spin.`,
     (n) => `${n} takes your glass, finishes it, and leans in close to make you taste it.`],
    [(n) => `${n} collects both glasses. "That's on the tab, by the way."`,
     (n) => `${n} collects both glasses and climbs off. "That's on the tab, by the way."`],
  ] },
  { name: 'the two-step', beats: [
    [(n) => `${n} pulls you up off the couch. "Dance with me, then."`,
     (n) => `${n} pulls you up off the couch and against her. "Dance with me, then."`],
    [(n) => `${n} steers you round the little room, laughing when you tread on her foot.`,
     (n) => `${n} steers you round the little room, hips locked to yours.`],
    [(n) => `${n} dips you, badly, and nearly drops you.`,
     (n) => `${n} dips you, badly, and lands on top of you on the couch.`],
    [(n) => `${n} pushes you back onto the couch. "Leave the leading to me next time."`,
     (n) => `${n} untangles herself, laughing. "Leave the leading to me next time."`],
  ] },
  { name: 'the strobe', beats: [
    [(n) => `${n} flicks the lamp switch and the room goes to strobe.`,
     (n) => `${n} flicks the lamp switch and the room goes to strobe.`],
    [(n) => `${n} is in a different place every flash, each one closer.`,
     (n) => `${n} is in a different place every flash, each one closer, each one wearing less.`],
    [(n) => `${n} is suddenly in your lap between one flash and the next.`,
     (n) => `${n} is suddenly in your lap between flashes, grinding hard to the beat.`],
    [(n) => `${n} switches the lamp back. "Headache? Everyone gets a headache."`,
     (n) => `${n} switches the lamp back, flushed. "Headache? Everyone gets a headache."`],
  ] },
  { name: 'the confession', beats: [
    [(n) => `${n} sits beside you and dances with her shoulders, talking low about nothing.`,
     (n) => `${n} sits sideways across you and talks low into your neck while she moves.`],
    [(n) => `${n} tells you she's saving up for a boat. You don't ask what for.`,
     (n) => `${n} tells you she's saving up for a boat, rolling her hips the whole time.`],
    [(n) => `${n} stands and does the rest of the song properly, like she means it.`,
     (n) => `${n} stands and does the rest of the song bare, like she means it.`],
    [(n) => `${n} picks up her things. "Don't tell anybody about the boat."`,
     (n) => `${n} kisses your forehead and picks up her things. "Don't tell anybody about the boat."`],
  ] },
];
const lastRoutine = new Map(); // playerId -> routine index

const vipNextTo = (zoneId) => {
  const z = getZone(zoneId);
  if (z?.flags?.mis_ok) return zoneId;
  return Object.values(z?.exits || {}).find((id) => getZone(id)?.flags?.mis_ok) || null;
};

async function cmdLapdance(args, raw, player, broadcast) {
  const nameStr = raw.replace(/^\S+\s*/, '').trim();
  const here = player.current_zone, vip = vipNextTo(here);
  if (!vip) return { type: 'error', message: "There's no private room here." };
  // the dancers in reach: this room's, and in the VIP the floor's next door
  const zones = here === vip ? [here, ...Object.values(getZone(here)?.exits || {})] : [here];
  const dancers = zones.flatMap((z) => getZoneNpcs(z)).filter(isStripper).filter((n) => !lapBusy.has(n.id));
  if (!dancers.length) return { type: 'error', message: 'Nobody is free for a private dance right now.' };
  let npc = dancers.length === 1 && !nameStr ? dancers[0] : null;
  if (!npc) {
    if (!nameStr) return { type: 'error', message: 'A private dance from whom? Try: lapdance <dancer>.' };
    const r = siftResolve(nameStr, dancers);
    if (r.type === 'none') return { type: 'error', message: `There's no "${nameStr}" free to dance.` };
    if (r.type === 'ambiguous') return { type: 'error', message: 'Which dancer? Be more specific.' };
    npc = r.candidate;
  }
  const until = Number(await getFlag('player', VIP_FLAG, player)) || 0;
  if (until < Date.now()) return { type: 'error', message: `${npc.name} shakes her head. "Private dances are in the red room, and the red room is for regulars. Tip your way in."` };
  if (!(await adjustCredits(player, -LAP_PRICE, undefined, 'strippers:lapdance'))) {
    return { type: 'error', message: `A private dance is ${LAP_PRICE}₵. You can't cover it.` };
  }
  lapBusy.set(npc.id, player.id);
  const bc = broadcast || getBroadcast(), home = npc.zone_id;

  // into the VIP, the dancer first
  if (npc.zone_id !== vip) { bc?.(npc.zone_id, { type: 'zone_event', message: `${npc.name} slips through the curtain into the VIP room.` }); moveNpcToZone(npc.id, vip); peopleChanged(home); }
  if (here !== vip) {
    bc?.(here, { type: 'zone_event', message: `${npc.name} takes ${player.handle} by the wrist and leads them through the curtain.` }, player.id);
    await dispatchAction({ type: 'TELEPORT', actor: player, params: { zone_id: vip }, context: { broadcast: bc } });
    const zone = getZone(vip);
    if (zone) sendToPlayer(player.id, { type: 'move', message: await describeZone(zone, player), zone: vip, minimap: getMinimapData(vip, 8, player) });
  }
  peopleChanged(vip);

  const layers = layersOf(npc);
  let ri = Math.floor(Math.random() * LAP_ROUTINES.length);
  if (ri === lastRoutine.get(player.id)) ri = (ri + 1) % LAP_ROUTINES.length;
  lastRoutine.set(player.id, ri);
  const routine = LAP_ROUTINES[ri];
  let beat = 0;
  const step = () => {
    const live = world.npcs.get(npc.id);
    // over if either of you left the room, or she was hurt
    if (!live || live._dead || live.zone_id !== vip || player.current_zone !== vip || live._combatTargetId) { lapBusy.delete(npc.id); return; }
    const [tame, graphic] = routine.beats[beat];
    // a layer off each beat, the last one gone by the third
    const want = layers.length ? Math.min(layers.length, Math.ceil(((beat + 1) * layers.length) / 3)) : 0;
    if (want > (live._clothingPeeled || 0)) {
      const g = layers[want - 1];
      tieredZoneLine(vip, `${live.name} drops ${g} on the table.`, `${live.name} peels off ${g} and drops it in your lap.`);
      live._clothingPeeled = want;
      heat.set(live.id, Math.max(heat.get(live.id) || 0, Math.floor((NAKED_AT * want) / Math.max(1, layers.length))));
    }
    idleTicks.set(live.id, 0);
    tieredZoneLine(vip, tame(live.name), graphic(live.name));
    peopleChanged(vip);
    beat++;
    if (beat < routine.beats.length) { setTimeout(step, LAP_BEAT_MS); return; }
    // done: back to the floor she came from (or the floor next door), and the tick dresses her
    setTimeout(() => {
      lapBusy.delete(npc.id);
      const n2 = world.npcs.get(npc.id);
      if (!n2 || n2._dead || n2.zone_id !== vip) return;
      const back = home !== vip ? home : (n2.work_zone_id || null);
      if (!back || back === vip) return;
      sendToZone(vip, { type: 'zone_event', message: `${n2.name} gathers up her things and goes back out to the floor.` });
      moveNpcToZone(n2.id, back);
      peopleChanged(vip); peopleChanged(back);
    }, LAP_BEAT_MS);
  };
  setTimeout(step, 1500);
  return { type: 'output', message: `You pay ${LAP_PRICE}₵ for a private dance. ${npc.name} smiles, says "${routine.name}, then," and points you at the couch.` };
}

export const commands = { tip: cmdTip, lapdance: cmdLapdance, privatedance: cmdLapdance };

// ── hands on a dancer, by spot ──────────────────────────────────────────────────
// MIS's `touch`/`grope`/`squeeze`/`fondle` on a dancer goes past the bouncer as any act does (mis.npc_act above), and
// in a VIP room, where she'll have it, she answers the spot (`mis.npcTouch`, sync). ROOM sends it as you press and
// drag on her with the mouse (`room.npcTouch`: `dancer: true`, and `tickled` while a touch is fresh, so the room sees
// her answer). RAM only.
const TOUCH_SAY = {
  hair:     ['She tips her head back into your hand.', 'She lets you, then shakes her hair back into place.'],
  cheek:    ['She turns her face into your palm for a second.', '"Careful with the makeup, sweetheart."'],
  neck:     ['She shivers and laughs at herself for it.', '"Mm. You found the one spot."'],
  shoulder: ['She rolls the shoulder under your hand like it\'s been a long shift.', '"Little lower and you\'re paying extra."'],
  hand:     ['She laces her fingers through yours and leads your hand where she wants it.', 'She squeezes back, then lets go.'],
  back:     ['She arches into it.', 'She leans back against you and keeps dancing.'],
  waist:    ['She sways her hips under your hands.', '"Hands where I can feel them. Good."'],
  thigh:    ['She hooks a leg over yours.', '"That\'s the expensive part."'],
};
const TOUCHED_MS = 2500;
const touchPick = (arr, npc) => arr[(Math.floor(Date.now() / 3000) + String(npc.id).length) % arr.length];
function dancerTouched({ npc, part }) {
  if (!isStripper(npc) || !getZone(npc.zone_id)?.flags?.mis_ok) return undefined;
  const spot = Object.keys(TOUCH_SAY).find((k) => String(part || '').toLowerCase().includes(k));
  if (!spot) return undefined;
  const now = Date.now(), fresh = now - (npc._touchedAt || 0) > TOUCHED_MS;
  npc._touchedAt = now;
  if (fresh) {
    peopleChanged(npc.zone_id);
    setTimeout(() => { if (Date.now() - npc._touchedAt >= TOUCHED_MS) peopleChanged(npc.zone_id); }, TOUCHED_MS + 100).unref?.();
  }
  const line = touchPick(TOUCH_SAY[spot], npc);
  return { message: line.startsWith('"') ? `${npc.name} says, ${line}` : line.replace(/^She/, npc.name) };
}
function dancerTouch(npc) {
  if (!isStripper(npc)) return undefined;
  return { dancer: true, ...(Date.now() - (npc._touchedAt || 0) < TOUCHED_MS ? { tickled: true } : {}) };
}
export const hooks = {
  'mis.npcTouch': (a) => { try { return dancerTouched(a); } catch { return undefined; } },
  'room.npcTouch': (npc) => { try { return dancerTouch(npc); } catch { return undefined; } },
};

// ── Thrown out ─────────────────────────────────────────────────────────────────
// Now and then, rarely, the bouncer decides a punter NPC has had enough: he hauls them up and marches them out of
// the door to the street, and the room watches them go (plugins/roomstage walks them to the doorway on npc.moved).
// About once in two hours of somebody being in the room. Only NPCs: a player is thrown out for something they did.
const EJECT_CHANCE = 0.004;   // per bouncer per 30s tick
const EJECT_LINES = [
  (b, p) => `${b} has watched ${p} long enough. He gets a fist in the back of their collar and walks them out of the door, feet barely touching.`,
  (b, p) => `${p} grabs at a dancer. ${b} is there before she's finished turning round, and ${p} goes out of the door with an arm up their back.`,
  (b, p) => `${b} leans down and says something to ${p}. ${p} argues. ${b} lifts them out of the seat by the belt and carries them to the door.`,
];
const EJECT_STREET = [
  (p, place) => `The door of ${place} bangs open and ${p} comes out of it backwards, sits down hard on the pavement, and the door shuts.`,
  (p, place) => `${p} is thrown out of ${place} and stumbles across the pavement, shouting at a door that doesn't care.`,
];
function bouncerTick() {
  for (const n of world.npcs.values()) {
    if (!n.flags?.bouncer || n._dead || n.zone_id !== n.work_zone_id) continue;
    const zoneId = n.zone_id, zone = getZone(zoneId);
    if (!isVenueZone(zone) || !getZonePlayers(zoneId).length || Math.random() >= EJECT_CHANCE) continue;
    const punters = getZoneNpcs(zoneId).filter((p) => !p.flags?.stripper && !p.flags?.bouncer && !p._dead && !p._combatTargetId
      && p.work_zone_id !== zoneId && !p._ai?.homeSleeping);
    if (!punters.length) continue;
    const dest = ejectableZone(n.flags?.bouncer_eject_zone) || fallbackEjectZone(zoneId);
    if (!dest) continue;
    const p = pick(punters);
    sendToZone(zoneId, { type: 'zone_event', message: pick(EJECT_LINES)(n.name, p.name) });
    p.posture = 'standing'; p.sittingOn = null; p.onFurniture = null;
    if (!moveNpcToZone(p.id, dest)) continue;
    emit('npc.moved', { npc: p, from: zoneId, to: dest, dir: 'out' });
    sendToZone(dest, { type: 'zone_event', message: pick(EJECT_STREET)(p.name, zone?.flags?.building_name || 'the club') });
    peopleChanged(zoneId);
  }
}
schedule('30s', bouncerTick);
