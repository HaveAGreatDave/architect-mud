// SLOTS — one-armed-bandit furniture. A machine in the room carries
// `flags.slot_machine`; `spin [bet]` deducts the bet in credits, rolls three
// weighted reels, and pays out on matches. Fully data-driven so any slot
// furniture reuses it:
//   flags.slot_machine   marks the furniture as playable (required, truthy)
//   flags.slot_min       minimum bet in credits (optional, default 5)
//   flags.slot_max       maximum bet in credits (optional, default 100)
//   flags.slot_default   the bet a bare `spin` uses (optional, default slot_min)
//
// The Lucky Bastard floor is the first customer. House-favoured: long-run RTP is
// roughly three-quarters of the money fed in — the machine always eats.
import { adjustCredits } from '../../server/engine/economy.js';
import { getZoneFurniture } from '../../server/engine/world.js';
import { logRender } from '../../server/engine/minigame.js';
import { emit } from '../../server/engine/events.js';

// ── WHICH MACHINE ────────────────────────────────────────────────────────────
// `spin [machine] [bet]`: the words that aren't the bet name the machine ("spin widow 50", "spin double or
// nothing", or the Room Stage's card sending the machine's own name). With no words it's the one you last
// played in this room, else the first. Filler words never decide it.
const FILLER = new Set(['the', 'a', 'an', 'at', 'on', 'slot', 'slots', 'machine', 'reels', 'reel', 'bandit', 'for', 'credits', 'cr']);
const lastMachine = new Map();   // player id → furniture id; RAM, a convenience only
const words = (str) => String(str || '').toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
function pickMachine(machines, args, player) {
  const byId = machines.find((m) => args.includes(String(m.id)));
  if (byId) return byId;
  const want = args.filter((a) => !/^\d+$/.test(a)).flatMap(words).filter((w) => !FILLER.has(w));
  if (!want.length) return machines.find((m) => m.id === lastMachine.get(player.id)) || machines[0];
  let best = null, bestN = 0;
  for (const m of machines) {
    const have = new Set([...words(m.name), ...words([].concat(m.flags?.aliases || []).join(' '))]);
    const n = want.filter((w) => have.has(w)).length;
    if (n > bestN) { best = m; bestN = n; }
  }
  return best;
}

// ── WHAT THE ROOM SHOWS ──────────────────────────────────────────────────────
// Each machine's last pull, by furniture id, for the Room Stage (plugins/roomstage `room.boards`): the reels it
// landed on, a count so the client knows a pull is new, and when (server ms), so a room opened long after a pull
// shows the reels stopped rather than spinning. RAM only; a restart shows blank reels, which is right.
const lastPull = new Map();
function roomBoards(zoneId) {
  let out;
  for (const f of getZoneFurniture(zoneId)) {
    const st = f.flags?.slot_machine && lastPull.get(f.id);
    if (st) (out ||= {})[f.id] = { slot: st };
  }
  return out;
}

// ── Reel model ───────────────────────────────────────────────────────────────
// Six single-width glyphs so the reel window always aligns in a <pre>. `weight`
// is the symbol's share of each independent reel strip (rarer 7s = rarer jackpot).
const SYMBOLS = [
  { s: '7', weight: 1,  name: 'sevens'   },
  { s: '$', weight: 3,  name: 'coins'    },
  { s: '★', weight: 4,  name: 'stars'    },
  { s: '♦', weight: 6,  name: 'diamonds' },
  { s: '♣', weight: 8,  name: 'clubs'    },
  { s: '♠', weight: 8,  name: 'spades'   },
];
const TOTAL_WEIGHT = SYMBOLS.reduce((a, x) => a + x.weight, 0);

// Payout is a multiplier of the bet = total credits returned. Three of a kind
// pays by symbol; a rare high-symbol pair pays a small consolation.
const TRIPLE = { '7': 75, '$': 40, '★': 20, '♦': 12, '♣': 8, '♠': 8 };
const PAIR   = { '7': 6,  '$': 4,  '★': 3 }; // only the three high symbols pay a pair

function spinReel() {
  let roll = Math.random() * TOTAL_WEIGHT;
  for (const sym of SYMBOLS) {
    if ((roll -= sym.weight) < 0) return sym.s;
  }
  return SYMBOLS[SYMBOLS.length - 1].s; // fp safety net
}

// Score a [a,b,c] reel result. Returns { mult, label, jackpot }.
function score(reels) {
  const [a, b, c] = reels;
  if (a === b && b === c) {
    return { mult: TRIPLE[a], label: `THREE ${symName(a)}`, jackpot: a === '7' };
  }
  // Count each high symbol; pay the best-paying pair present.
  for (const sym of ['7', '$', '★']) {
    const n = reels.filter(r => r === sym).length;
    if (n === 2) return { mult: PAIR[sym], label: `pair of ${symName(sym)}`, jackpot: false };
  }
  return { mult: 0, label: null, jackpot: false };
}

function symName(s) {
  return SYMBOLS.find(x => x.s === s)?.name || s;
}

// ── ASCII reel window ────────────────────────────────────────────────────────
// Wide enough for the longest cabinet name on the floor ("DOUBLE OR NOTHING").
const IN = 19; // inner width between the ║ walls

function center(str, width = IN) {
  const s = String(str);
  const pad = Math.max(0, width - visibleLen(s));
  const left = Math.floor(pad / 2);
  return ' '.repeat(left) + s + ' '.repeat(pad - left);
}
// The glyphs are single-column, but count them plainly (no HTML in the box).
function visibleLen(s) { return [...s].length; }

// THE MARQUEE IS THE CABINET'S OWN NAME, never a hardcoded venue. It read
// "THE NEON VIG" long after that venue was renamed The Lucky Bastard, which is
// exactly the failure a derived title can't have: three machines on this floor
// are called Lucky Seven, Double or Nothing and Widow Maker, and each now says
// so. The plugin is meant to be reusable for ANY slot furniture, and a house
// name baked into the renderer was the one thing stopping that being true.
function marquee(machineName) {
  return String(machineName || 'SLOTS').replace(/\s*slot machine\s*$/i, '').toUpperCase();
}

function renderMachine(machineName, reels, result, bet, winnings, balance, machineId) {
  const reelLine = `${reels[0]}     ${reels[1]}     ${reels[2]}`; // spaced trio
  const verdict = result.mult
    ? (result.jackpot ? '★ JACKPOT ★' : 'WINNER')
    : '- no luck -';
  const rule = '═'.repeat(IN + 2);
  const box = [
    `╔${rule}╗`,
    `║ ${center(marquee(machineName))} ║`,
    `╠${rule}╣`,
    `║ ${center('')} ║`,
    `║ ${center(reelLine)} ║`,
    `║ ${center('')} ║`,
    `╠${rule}╣`,
    `║ ${center(verdict)} ║`,
    `╠${rule}╣`,
    `║ ${center('▸ PULL AGAIN ◂')} ║`,
    `╚${rule}╝`,
  ].join('\n');

  const y = (s) => `<span style="color:var(--yellow)">${s}</span>`;
  const g = (s) => `<span style="color:var(--green,#6f6)">${s}</span>`;
  const r = (s) => `<span style="color:var(--red,#f66)">${s}</span>`;
  const tail = result.mult
    ? `${g(`${result.label} pays ×${result.mult}`)}, and you rake in ${g(`₵ ${winnings.toLocaleString()}`)}.`
    : `${r('The reels settle wrong.')} The ${machineName} keeps your ₵ ${bet}.`;

  // The whole reel window is clickable — click to pull again for the same bet.
  const lever = `<span class="action-link slot-pull" data-action="cmd" data-cmd="spin ${machineId} ${bet}" data-label="spin ${bet}" title="Pull the ${machineName} again for ₵ ${bet}"><pre>${box}</pre></span>`;

  // The verdict starts BELOW the cabinet, always. `lever` is an inline span
  // wrapping a block <pre>, so the tail used to try to share the pre's last line
  // and rode up alongside the machine. A block of its own is the whole fix, and
  // it also means the reading order matches the looking order: cabinet, then what
  // it did to you, then what it cost.
  return `${lever}<div class="slot-verdict">${tail}</div>`
    + `<div class="text-dim">bet ₵ ${bet}  ·  balance ${y(`₵ ${balance.toLocaleString()}`)}</div>`;
}

// The one-line record. Same facts as the cabinet, no frame: the reels as they
// landed, what they paid, what it cost and what is left.
function renderLine(machineName, reels, result, bet, winnings, balance, machineId) {
  const y = (s) => `<span style="color:var(--yellow)">${s}</span>`;
  const g = (s) => `<span style="color:var(--green,#6f6)">${s}</span>`;
  const r = (s) => `<span style="color:var(--red,#f66)">${s}</span>`;
  const face = `[ ${reels.join(' ')} ]`;
  const verdict = result.mult
    ? g(`${result.jackpot ? '★ JACKPOT ★ ' : ''}${result.label} ×${result.mult}: ₵ ${winnings.toLocaleString()}`)
    : r('no luck');
  return `<span class="action-link slot-pull" data-action="cmd" data-cmd="spin ${machineId} ${bet}" data-label="spin ${bet}"`
    + ` title="Pull the ${machineName} again for ₵ ${bet}">${face}</span> ${verdict}`
    + `<span class="text-dim">  ·  bet ₵ ${bet}  ·  balance ${y(`₵ ${balance.toLocaleString()}`)}</span>`;
}

// ── Command ──────────────────────────────────────────────────────────────────
async function cmdSpin(args, raw, player, broadcast) {
  const machines = getZoneFurniture(player.current_zone).filter(f => f.flags?.slot_machine);
  if (!machines.length) return { type: 'error', message: "There's no slot machine here to play." };
  const machine = pickMachine(machines, args, player);
  if (!machine) return { type: 'error', message: `Which one? ${machines.map((m) => marquee(m.name).toLowerCase()).join(', ')}.` };

  const min = Math.max(1, Number(machine.flags?.slot_min ?? 5));
  const max = Math.max(min, Number(machine.flags?.slot_max ?? 100));
  const def = Math.min(max, Math.max(min, Number(machine.flags?.slot_default ?? min)));

  // The only numeric token is the bet; ignore stray words so `spin the slots`
  // and `spin 25` both work.
  const betTok = args.map(a => parseInt(a, 10)).find(n => Number.isFinite(n));
  const bet = betTok == null ? def : betTok;
  if (!Number.isFinite(bet) || bet < min) return { type: 'error', message: `Minimum bet is ₵ ${min}. Try: spin ${def}` };
  if (bet > max) return { type: 'error', message: `Table max is ₵ ${max} a pull.` };

  // Take the money first — the guarded debit is the affordability check.
  const paid = await adjustCredits(player, -bet, undefined, 'slots:bet');
  if (!paid) return { type: 'error', message: `You don't have ₵ ${bet} on hand.` };

  const reels = [spinReel(), spinReel(), spinReel()];
  const result = score(reels);
  const winnings = result.mult ? bet * result.mult : 0;
  if (winnings) await adjustCredits(player, winnings, undefined, 'slots:win');
  lastMachine.set(player.id, machine.id);
  // the reels in the room spin to this (gl/room-slots.js); the result is decided, the picture only shows it
  const prev = lastPull.get(machine.id);
  lastPull.set(machine.id, { reels, spin: (prev?.spin || 0) + 1, at: Date.now(), mult: result.mult, jackpot: result.jackpot, bet, win: winnings, by: player.id });
  emit('room.boardChanged', { zoneId: player.current_zone, furnitureId: machine.id });

  // Liveliness — a big win lights up the whole floor.
  if (result.jackpot) {
    broadcast(player.current_zone, { type: 'zone_event', message: `The ${machine.name} erupts: bells, sirens, a column of light. ${player.handle} just hit the ${result.label.toLowerCase()} for ₵ ${winnings.toLocaleString()}!` }, player.id);
  } else if (result.mult >= 12) {
    broadcast(player.current_zone, { type: 'zone_event', message: `Coins clatter into the tray as ${player.handle}'s machine pays out.` }, player.id);
  }

  // The cabinet is the SHOW; the character box is the RECORD, and it always
  // prints. Same contract the card reveal states about itself — the overlay can
  // be closed, suppressed or never opened and the player has still been told
  // every reel, the payout and their balance, which is what makes suppressing it
  // at the bottom Display Mode rung safe rather than lossy.
  //
  // Nothing here is decided client-side: the reels were rolled and the credits
  // moved before this returns. The panel spins to a result it was handed.
  return logRender(player, {
    type: 'slots_spin',
    message: renderMachine(machine.name, reels, result, bet, winnings, player.credits, machine.id),
    // …but the RECORD is not the SHOW. When the cabinet opens, the eleven-line
    // box underneath it is the same information twice, and a slot machine is
    // played in bursts — ten pulls buried the rest of the log. So the payload
    // carries a one-line record too, and the client prints whichever one it did
    // not just draw. Nothing is lost at any rung: reels, verdict, cost, balance.
    logLine: renderLine(machine.name, reels, result, bet, winnings, player.credits, machine.id),
    machineId: machine.id,
    machineName: machine.name,
    marquee: marquee(machine.name),
    reels,
    symbols: SYMBOLS.map(s => s.s),
    label: result.label,
    mult: result.mult,
    jackpot: result.jackpot,
    bet, winnings, min, max,
    balance: player.credits,
  });
}

export const commands = { spin: cmdSpin, slots: cmdSpin };
export const hooks = { 'room.boards': roomBoards };
// for regress.js
export const _test = { pickMachine, roomBoards, lastPull };
