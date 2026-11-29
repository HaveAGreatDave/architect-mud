// TRADING CARDS — mint, packs, shelf.
//
// A card is a frozen snapshot of somebody. A PLAYER mints themselves at a terminal,
// because the card system deliberately does NOT follow anybody around — tracking
// every player's kit for a collectible would be a hot-path cost — so a player has
// to walk somewhere and hand the system the moment. An NPC or ENEMY needs no such
// thing: their rows ARE static content, so those cards are struck unattended when a
// series opens and can never go stale.
//
// Nothing here is on a hot path. Card reads are cold, the pool is cached in memory
// behind one writer, and no tick is registered.
import { randomUUID } from 'crypto';
import { logRender } from '../../server/engine/minigame.js';
import { query } from '../../server/models/db.js';
import { adjustCredits } from '../../server/engine/economy.js';
import { getZoneFurniture, getZone, world, getOrg, getPlayerMembership } from '../../server/engine/world.js';
import { isPluggedIn } from '../appliances/index.js';
import { getGameDateTime } from '../../server/engine/environment.js';
import {
  buildPlayerCard, buildNpcCard, buildEnemyCard, rollSleeve, RANKS, RANK_WEIGHT,
  BUDGET, SILENCE, pickQuote, mulberry32, isHotSeed, HOT_RANK_WEIGHT, HOT_CHANCE, narration,
} from './builder.js';
import {
  slotsFor, slotLeft, totalLeft, fullestSlot, takeFromSlot, normaliseSlot, SLOT_CODES,
} from './machine.js';
import { escapeHtml as esc } from '../../server/engine/html.js';
import { SPORTS, SPORTS_PACK_PRICE, leagueOfWord } from './sports.js';
import { buySportsPack, openSportsPack, heldSportsLeague } from './sports-verbs.js';
import { playerPhoto, npcPhoto, enemyPhoto } from './photo.js';
import { ARCHIDECK } from '../../client/shared/archideck.js';
import { makeCatalogueVerbs, CATALOGUE_ITEM } from './catalogue.js';
import { giveItemById } from '../../server/engine/inventory.js';

const MINT_FEE = 2500;
// THESE TWO NUMBERS ARE COUPLED — never move one without the other.
//
// Scrap is the FLOOR under the pack price. A shelf near completion pulls mostly
// duplicates, so a sleeve's worst case is `size × SCRAP_VALUE` coming straight
// back out; if that ever reaches PACK_PRICE the machine stops being a gamble and
// becomes a money printer, and the correct play becomes buying packs forever.
// Worst case here is the 1% nine-card mis-cut: 9 × 25 = ₵225 against ₵250, so
// even the fattest all-dupe sleeve loses money. Keep that inequality true.
//
// The absolute level is set by the job board, not by what a card "feels" worth:
// gigs pay ₵10–15 at the bottom and average ₵88, so ₵250 is about three ordinary
// jobs — an impulse buy you can make several times a session, which is what the
// reveal is built to invite. It sat at ₵900 while a pack was a one-off curiosity;
// that was the price of a Surveillance Deck, and nothing at that price gets
// bought on a whim.
const PACK_PRICE = 250;
const SCRAP_VALUE = 25;
const MINT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
// The sleeve is a real inventory row, not an abstraction. You buy an unopened
// pack, you carry it, and you tear it when you feel like it — which is the whole
// reason the reveal is worth animating: the moment is CHOSEN, not a side effect
// of paying. It also means a sleeve can sit in a drawer, be dropped, or be given
// away unopened, all of which fall out of it being an ordinary item for free.
const PACK_ITEM = 'card_foil_sleeve';

// ── in-memory state ────────────────────────────────────────────────────────────
// Recent speech per player, for the Overheard region. Capped, never persisted:
// a restart forgetting what you said an hour ago is the correct amount of memory.
const recentSay = new Map();          // playerId -> [{ text, zoneId, at }]
// The pose a mint preview showed, so the strike that follows prints it (photo.js). RAM only.
const mintSeeds = new Map();          // playerId -> { seed, at }
const MINT_SEED_MS = 30 * 60 * 1000;
// The pack pool, cached behind one writer (mint + strike). See architecture.md
// read tiers: a pack pull must not hit the DB for the whole catalogue.
let pool = null;                      // [{ id, rarity, subject_name, subject_type }]

function invalidatePool() { pool = null; }

// A rank the pool can't fill yet (nobody has minted an Epic) steps DOWN to the
// nearest populated rank, never sideways into the whole catalogue — otherwise a
// rolled Epic quietly pays out a random Common and the guarantee on the last card
// stops meaning anything.
// `floorIdx` is the lowest rank this slot may ever pay out. The hit card passes 1
// (uncommon), which is what keeps the every-sleeve guarantee true even on a young
// pool: it steps UP rather than dropping to Common.
// `rand` is the sleeve's own seeded generator when it came off a coil, so which
// face fills a rank is fixed too — for the pool as it stands at tear time.
export function pickAtRank(catalogue, rank, floorIdx = 0, rand = Math.random) {
  const at = i => catalogue.filter(c => c.rarity === RANKS[i]);
  const start = RANKS.indexOf(rank);
  for (let i = start; i >= floorIdx; i--) {          // best available at or below
    const set = at(i);
    if (set.length) return set[Math.floor(rand() * set.length)];
  }
  for (let i = start + 1; i < RANKS.length; i++) {   // nothing below: step up
    const set = at(i);
    if (set.length) return set[Math.floor(rand() * set.length)];
  }
  return catalogue[Math.floor(rand() * catalogue.length)];
}

async function getPool() {
  if (pool) return pool;
  const { rows } = await query(
    `SELECT id, rarity, subject_name, subject_type FROM cards WHERE pool_weight > 0`
  );
  pool = rows;
  return pool;
}

function onSay({ player, text, zoneId }) {
  if (!player?.id || !text) return;
  const list = recentSay.get(player.id) || [];
  list.unshift({ text: String(text), zoneId, at: Date.now() });
  recentSay.set(player.id, list.slice(0, 12));
}

// Candidate quotes: said HERE, in the last 30 minutes, newest first. The builder
// picks the first that fits 90 chars — it never edits a line to make it fit.
function quotesFor(player) {
  const cutoff = Date.now() - 30 * 60 * 1000;
  return (recentSay.get(player.id) || [])
    .filter(s => s.at >= cutoff && s.zoneId === player.current_zone)
    .map(s => s.text);
}

// ── the line you WANT on it ────────────────────────────────────────────────────
// A quote you compose rather than one overheard. This is a staging buffer, not
// state: in memory, cleared when the card is struck, and worth nothing if it is
// lost to a restart — so it stays out of the DB entirely, like recentSay above.
//
// It is offered FIRST to pickQuote rather than bypassing it, which is the whole
// point: a written quote is held to exactly the same gate as an overheard one.
// Over budget, token-bearing or command-shaped lines are refused here, in front
// of the player, instead of silently becoming the silence copy after they have
// paid. The card never edits a quote to fit and this must not become the one
// place that does.
const pendingQuote = new Map();       // playerId -> string

function quoteProblem(text) {
  const q = String(text || '').trim().replace(/\s+/g, ' ');
  if (!q) return 'Say something, or clear it with <span class="cmd">mintquote clear</span>.';
  if (q.length > BUDGET.quote) return `That is ${q.length} characters. The line on a card is ${BUDGET.quote}, and the press doesn't shrink type to make room.`;
  if (/[${]/.test(q)) return "Substitution tokens ($enemy, {name}) print as themselves on a card that's never re-rendered. Write it out.";
  if (/^[./@;]/.test(q)) return 'That reads as a command, not as something you said.';
  // Held to the same gate as an overheard line, as an AUTHORED candidate — see
  // pickQuote. Every rule that can refuse a written line now has its own sentence
  // above explaining itself, so this last one should be unreachable; it stays as
  // the backstop that keeps the two ends honest, because the refusal a player can
  // do nothing about is the one that must never fire silently at mint time.
  if (pickQuote([{ text: q, authored: true }]) === SILENCE) return "The press won't take that line.";
  return null;
}

async function cmdMintQuote(args, raw, player, broadcast) {
  // READ `raw`, NOT `args`. The dispatcher lowercases the whole input line before
  // splitting it (commands/index.js: `raw.toLowerCase().split(...)`), which is
  // right for verbs and targets and fatal for prose: a quote typed as "I have made
  // a terrible mistake" would print with a small i. Any verb that takes a line the
  // player WROTE has to come off raw to keep their capitals. (It no longer decides
  // whether the line is ACCEPTED — see the authored candidate in pickQuote — but
  // the case a player typed is still theirs and the card prints it verbatim.)
  const text = String(raw || '').replace(/^\s*\S+\s*/, '').trim();
  if (/^(clear|none|off)$/i.test(text)) {
    pendingQuote.delete(player.id);
  mintSeeds.delete(player.id);
    return { type: 'output', message: 'Quote cleared. The card will use whatever you were last heard saying.' };
  }
  if (!text) {
    const held = pendingQuote.get(player.id);
    return {
      type: 'output',
      message: held
        ? `Your card will read: <span class="card-quote">“${esc(held)}”</span>\n<span class="text-dim"><span class="cmd">mintquote clear</span> to drop it.</span>`
        : `No quote set. <span class="cmd">mintquote &lt;line&gt;</span> writes one, up to ${BUDGET.quote} characters.`,
    };
  }
  const bad = quoteProblem(text);
  if (bad) return { type: 'error', message: bad };
  const q = text.trim().replace(/\s+/g, ' ');
  pendingQuote.set(player.id, q);
  return {
    type: 'output',
    message: `Your card will read: <span class="card-quote">“${esc(q)}”</span>\n`
      + `<span class="text-dim">${BUDGET.quote - q.length} character${BUDGET.quote - q.length === 1 ? '' : 's'} spare. <span class="cmd">mint</span> to see it set.</span>`,
  };
}

// ── furniture lookup ───────────────────────────────────────────────────────────
// The dispatcher hands plugin commands an ARRAY of words (commands/index.js:188).
const argStr = a => (Array.isArray(a) ? a.join(' ') : String(a || '')).trim();

const mintHere = z => getZoneFurniture(z).find(f => f.flags?.card_mint);
// A room can hold a Draft machine and a league's machine side by side (Kimble's does), so
// a league word picks the league's (`buypack deadball`) and no word picks the Draft one,
// falling back to whichever machine is there.
const machineHere = (z, league = null) => {
  const all = getZoneFurniture(z).filter(f => f.flags?.vends_packs);
  if (league) return all.find(f => f.flags.card_league === league) || null;
  return all.find(f => !f.flags.card_league) || all[0] || null;
};

// ── striking a card ────────────────────────────────────────────────────────────
async function nextSerial(series) {
  const { rows } = await query('SELECT COALESCE(MAX(serial),0)+1 AS n FROM cards WHERE series=$1', [series]);
  return Number(rows[0]?.n) || 1;
}

async function insertCard(card, { series = 1, zoneId = null, poolWeight } = {}) {
  const serial = await nextSerial(series);
  const weight = poolWeight != null ? poolWeight : (RANK_WEIGHT[card.rarity] ?? 0);
  const { rows } = await query(
    `INSERT INTO cards (series, serial, subject_type, subject_ref, subject_name, body, spec,
                        text_blocks, rarity, power, zone_id, pool_weight)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id, serial`,
    [series, serial, card.subject_type, card.subject_ref, card.subject_name, card.body,
     JSON.stringify(card.spec || {}), JSON.stringify(card.text_blocks || {}),
     card.rarity, card.power || 0, zoneId, weight]
  );
  invalidatePool();
  return { id: rows[0].id, serial: rows[0].serial, series };
}

async function grant(playerId, cardId) {
  const { rows } = await query(
    `INSERT INTO card_holdings (player_id, card_id, qty) VALUES ($1,$2,1)
     ON CONFLICT (player_id, card_id) DO UPDATE SET qty = card_holdings.qty + 1
     RETURNING qty`,
    [playerId, cardId]
  );
  return Number(rows[0]?.qty) || 1;
}

// ── rendering ──────────────────────────────────────────────────────────────────
const RANK_CLASS = { common: 'text-dim', uncommon: 'card-r-uncommon', rare: 'card-r-rare',
                     epic: 'card-r-epic', legendary: 'card-r-legendary', architect: 'card-r-architect' };
const rankSpan = r => `<span class="card-rank ${RANK_CLASS[r] || 'text-dim'}">${r.toUpperCase()}</span>`;

// The record strip on a player card. Every element is omitted rather than
// zeroed when it has nothing to say — except the kill count, which is printed at
// zero on purpose, because "0 kills" on a trading card is a fact about somebody.
function recordLine(r) {
  const bits = [];
  if (r.xp) bits.push(`XP <b>${Number(r.xp).toLocaleString('en-US')}</b>`);
  for (const s of r.skills || []) bits.push(`${s.name} <b>${s.level}</b>`);
  bits.push(r.alignment || 'Unaligned');
  if (r.corp) bits.push(`<span class="card-corp">⟨${r.corp}⟩</span>`);
  const k = Number(r.kills) || 0;
  bits.push(`${k} kill${k === 1 ? '' : 's'}`);
  return bits.join(' <span class="text-dim">·</span> ');
}

// ⚠ Every text region is escaped here, at render. The quote is player text
// (mintquote, or a line overheard from say) and a card is collected by other
// players, so it was stored XSS. Escaping at render covers every card already
// struck; the authored sources carry no markup.
// THE ARCHIDECK FACE. A card with a photograph (spec.photo, photo.js) is two-sided, as a real trading card is: the
// FRONT is the picture, full bleed, with the name, the rank and the number on it; the BACK is everything below,
// the prose and the record, unchanged. They are one element, and the client turns it over (archicard.js): the log
// lays the two side by side, the reveal and the Binder show the front with a TURN OVER control. The photo slot
// carries the photograph's spec as data and the client shoots it (card-photo.js); without WebGL the slot keeps a
// drawn stand-in, so the card is never blank.
// ⚠ The front's name and rank keep .card-handle / .card-sub / .card-power, which the reveal's shimmer walks
// (cardpack.js SHIMMER_ORDER), and the back keeps every class it had.
const POWER_WORD = (row) => (row.subject_type === 'enemy' ? 'Threat' : row.subject_type === 'npc' ? 'Standing' : 'Power');
const KIND_WORD = { player: 'Player', npc: 'Local', enemy: 'Hostile' };
function archiFront(row) {
  const t = row.text_blocks || {}, ph = row.spec.photo;
  const no = String(row.serial).padStart(4, '0');
  return `<span class="archi-front">`
    + `<span class="card-photo archi-photo" data-archi="${esc(JSON.stringify(ph))}" data-rank="${esc(row.rarity)}"><span class="archi-standin" aria-hidden="true"></span></span>`
    + `<span class="archi-holo" aria-hidden="true"></span><span class="archi-glint" aria-hidden="true"></span>`
    + `<span class="archi-top"><span class="archi-brand">${ARCHIDECK.name}</span><span class="archi-ed">${row.subject_type === 'player' ? 'Player' : '1st Ed.'}</span></span>`
    + `<span class="archi-plate">`
    + `<span class="card-handle archi-name">${esc(row.subject_name)}</span>`
    + `<span class="card-sub archi-sub">${esc(t.epithet || KIND_WORD[row.subject_type] || row.subject_type)} · ${rankSpan(row.rarity)}</span>`
    + `<span class="archi-foot"><span class="archi-no">№ ${no}</span><span class="card-power archi-power">${POWER_WORD(row)} <b>${row.power}</b></span></span>`
    + `</span>`
    + `<button type="button" class="archi-turn" data-archi-turn title="Turn the card over">⟲</button>`
    + `</span>`;
}

export function renderCard(row) {
  const t = row.text_blocks || {};
  const s = row.spec || {};
  const out = [];
  const archi = !!s.photo;
  out.push(`<span class="card-face card-${row.rarity}${archi ? ' archi' : ''}"${archi ? ` data-rank="${esc(row.rarity)}" data-kind="${esc(row.subject_type)}"` : ''}>`);
  if (archi) out.push(archiFront(row), '<span class="archi-back">');
  out.push(`<span class="card-serial">${archi ? `${ARCHIDECK.name} · ${ARCHIDECK.editionName}` : `Series ${row.series}`} · № ${String(row.serial).padStart(4, '0')}</span>`);
  out.push(`<span class="${archi ? 'archi-backname' : 'card-handle'}">${esc(row.subject_name)}</span>`);
  out.push(`<span class="${archi ? 'archi-backsub' : 'card-sub'}">${esc(t.epithet || row.subject_type)} · ${rankSpan(row.rarity)}</span>`);
  // The physical line, the way a real card carries HT/WT. Lifted from the
  // subject's own description, so it can never argue with the prose below it —
  // and simply absent when nobody wrote anything physical down.
  if (t.marks) out.push(`<span class="card-marks">${esc(t.marks)}</span>`);
  // TWO PARAGRAPHS OF PROSE, NO HEADINGS, AND THE SPOKEN LINE UNDER THEM. The
  // labels used to announce each region ("Last seen", "In their own words") and
  // that is what made the face read as a form rather than as writing — the reader
  // can already tell prose from a quotation by looking at it.
  if (t.last_seen) out.push(`<span class="card-block card-narration">${esc(t.last_seen)}</span>`);
  if (t.origin) {
    // ⚠ THE SECOND PARAGRAPH IS PROSE, ALWAYS — see narration() in builder.js for
    // what it used to do instead and why that was wrong. The setting happens HERE
    // rather than at strike, so every card already in a binder obeys the rule too.
    // An enemy's second paragraph is what it leaves behind; it has no speaker to
    // name, so it prints exactly as stored.
    out.push(`<span class="card-block card-narration">${esc(row.subject_type === 'enemy' ? t.origin : narration(row.subject_name, t.origin))}</span>`);
  }
  // What it is made of, for a thing that does not talk — see anatomyLine. It sits
  // where the quote would have been and takes that region's own colour, so the
  // card has the same shape whether the subject speaks or not.
  if (t.anatomy) out.push(`<span class="card-quote">${esc(t.anatomy)}</span>`);
  // ⚠ AN EMPTY QUOTE IS A REGION THAT IS NOT THERE, AND SO IS A SILENT ONE. Most
  // subjects never say a printable word — 52 of 215 NPCs, 56 of 64 enemies, and
  // any player who was quiet at the terminal — and a card printing "— said nothing
  // worth printing —" reads as a card that failed to fill rather than as a quiet
  // person. The sentinel is a message for the MINT, where somebody can still write
  // a line before they pay; it is not a line for an object struck once and kept.
  if (t.quote && t.quote !== SILENCE) out.push(`<span class="card-quote">“${esc(t.quote)}”</span>`);
  if (s.record) out.push(`<span class="card-block"><span class="card-lbl">Record</span>${recordLine(s.record)}</span>`);
  if (s.hp_max) out.push(`<span class="card-block"><span class="card-lbl">Field data</span>HP ${s.hp_max} · hit ${s.hit ?? 1} · dodge ${s.dodge ?? 1}</span>`);
  if (archi) out.push(`<span class="archi-backpower">${POWER_WORD(row)} <b>${row.power}</b></span>`, '</span>');
  else out.push(`<span class="card-power">${POWER_WORD(row)} <b>${row.power}</b></span>`);
  out.push(`</span>`);
  return out.join('');
}

// ── the dossier ────────────────────────────────────────────────────────────────
// Everything a photograph cannot see, gathered ONCE at the mint terminal. This is
// the only place in the plugin that reaches across into other systems, and it is
// deliberately a COLD path — `mint` is one command typed at one machine, so the
// two awaited reads here (lifetime XP, skill IP) are affordable in a way that the
// same reads on any hot path would not be. Everything else is a sync in-memory
// read by contract: augments, mutations, psionics, mastery and org membership all
// serve from the live player object.
//
// The builder stays pure: it takes this object and never fetches anything.
//
// ⚠ EVERY CROSS-SYSTEM MODULE HERE IS LOADED AT CALL TIME, NEVER AT THE TOP OF
// THE FILE. Hoisting these to static imports pulls half the engine into this
// plugin's module graph at boot and reorders initialisation ahead of the world
// map — it took the prologue skyline, the tablet map, voidwalking, trucking and
// the yacht down with it, and none of those failures mention cards. The mint is
// one command at one machine, so an import at call time costs nothing.
async function gatherDossier(player) {
  const [
    { getTotalXp },
    { getPlayerSkills, SKILLS },
    { getPlayerIdeologyRep, classifyLean, PATHS },
    { getFlag },
    { getMutations, naturalWeaponName },
    { psiRank, RANKS: PSI_RANKS },
    { getAugments },
    { DISCIPLINES },
    { effectiveRank },
  ] = await Promise.all([
    import('../../server/engine/ip.js'),
    import('../../server/engine/skills.js'),
    import('../../server/engine/ideologies.js'),
    import('../../server/engine/flags.js'),
    import('../../server/engine/mutations.js'),
    import('../../server/engine/psionics.js'),
    import('../augments/state.js'),
    import('../mastery/state.js'),
    import('../mastery/purity.js'),
  ]);

  const [xp, skillIp] = await Promise.all([
    getTotalXp(player.id).catch(() => 0),
    getPlayerSkills(player.id).catch(() => ({})),
  ]);

  // Top three by LEVEL, which is what the skills sheet shows, so a card can never
  // disagree with the sheet the player checked before paying.
  const skills = Object.values(SKILLS)
    .map(s => ({ name: s.name, level: Math.floor((skillIp[s.id]?.ip || 0) / 100) }))
    .filter(s => s.level > 0)
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))
    .slice(0, 3);

  // Alignment is the lean, not a membership — you do not join an order, you end
  // up resembling one. Nobody who has taken no side is labelled as having one.
  let alignment = 'Unaligned';
  try {
    const reps = await getPlayerIdeologyRep(player.id);
    const stance = Number(await getFlag('player', 'stance_axis', player)) || 0;
    const paths = {};
    for (const p of PATHS) paths[p] = Number(await getFlag('player', `path_${p}`, player)) || 0;
    alignment = classifyLean(stance, paths, reps)?.name || 'Unaligned';
  } catch { /* an unaligned card is the correct failure */ }

  const membership = getPlayerMembership(player.id);
  const org = membership ? getOrg(membership.org_id) : null;
  const corp = org ? (org.flags?.tag || (org.name || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4) || null) : null;

  // Chrome, by its own names. Two at most reach the sentence; the builder handles
  // the "more hardware than most people own" case above that.
  const chrome = safe(() => getAugments(player).map(a => a.aug?.name).filter(Boolean), []);

  // Only VISIBLE mutations. A card is a photograph and a hidden mutation is, by
  // its own authored definition, not in it — see visibilityOfMutation().
  const flesh = safe(() => getMutations(player)
    .filter(m => m.visibility && m.visibility !== 'hidden')
    .map(m => String(m.mutation?.name || '').toLowerCase())
    .filter(Boolean), []);

  // The best discipline they actually have RIGHT NOW — effectiveRank, so chrome
  // and mutation lower it exactly as they do everywhere else, stain included.
  const mastery = safe(() => {
    let best = null, bestV = 0;
    for (const d of DISCIPLINES) {
      const v = effectiveRank(player, d);
      if (v > bestV) { bestV = v; best = d; }
    }
    return bestV >= 40 ? `a ${best}-trained hand` : null;   // 'practised' and up
  }, null);

  // ⚠ Seer and above ONLY. See disciplineClause() in builder.js.
  const psionic = safe(() => {
    const i = PSI_RANKS.indexOf(String(psiRank(player) || ''));
    return i >= 0 && i >= PSI_RANKS.indexOf('seer');
  }, false);

  return {
    xp, skills, alignment, corp,
    kills: Number(player.player_kills) || 0,
    chrome, flesh, mastery, psionic,
    naturalWeapon: safe(() => naturalWeaponName(player), null),
  };
}
// A card must never fail to strike because a system the player doesn't use threw.
function safe(fn, dflt) { try { return fn() ?? dflt; } catch { return dflt; } }

// ── verbs ──────────────────────────────────────────────────────────────────────

async function cmdMint(args, raw, player, broadcast) {
  const machine = mintHere(player.current_zone);
  if (!machine) return { type: 'error', message: "There's no mint terminal here. The Coldwater Mint keeps its machines somewhere respectable." };
  if (!isPluggedIn(machine)) return { type: 'error', message: `The ${machine.name} is dark. No power, no card.` };

  const confirming = /^(confirm|yes|y)$/i.test(argStr(args));

  const { rows: equipped } = await query(
    `SELECT item_id, layer, condition FROM player_inventory WHERE player_id=$1 AND is_equipped=1`,
    [player.id]
  );
  const { physicalDescription } = await import('../../server/engine/appearance.js');
  // A written quote goes to the FRONT of the candidate list, not around the
  // picker: pickQuote still decides, so a composed line and an overheard one are
  // held to the same rules and the card keeps its one gate.
  const written = pendingQuote.get(player.id);
  const overheard = quotesFor(player);
  const card = buildPlayerCard({
    player, equipped,
    physLine: physicalDescription(player, false) || '',
    // ⚠ The written line goes in AS AUTHORED, or the press accepts it at
    // `mintquote` and then quietly drops it here — the player sees their line
    // confirmed, pays, and gets somebody else's overheard remark on the card.
    quotes: written ? [{ text: written, authored: true }, ...overheard] : overheard,
    dossier: await gatherDossier(player),
  });
  // THE PHOTOGRAPH: this body in these clothes, posed (photo.js). The preview picks the pose's seed and the strike
  // reuses it, so the pose you're shown is the pose you pay for; change clothes between the two and the card shows
  // what you changed into, because it's what you had on when it struck. Held in RAM a while, never persisted.
  let held = mintSeeds.get(player.id);
  if (!held || Date.now() - held.at > MINT_SEED_MS) { held = { seed: `player:${player.id}:${Date.now()}`, at: Date.now() }; mintSeeds.set(player.id, held); }
  card.spec = { ...(card.spec || {}), photo: playerPhoto(player, equipped, card.rarity, held.seed) };

  // PREVIEW FIRST, always. Nobody should pay and THEN discover their quote
  // didn't qualify.
  if (!confirming) {
    const gaps = [];
    if (!card.text_blocks.origin) gaps.push('no <b>.describe</b> text will print: write one with <span class="cmd">describe</span> first');
    if (!card.text_blocks.quote) gaps.push('nothing you said here recently fits the quote line: write one with <span class="cmd">mintquote</span>');

    // THE PRESS IS THE SHOW; THIS TEXT IS THE RECORD. Same contract the pack
    // reveal states about itself: `message` always prints, so the cabinet can be
    // closed, suppressed at the bottom Display Mode rung, or never opened, and
    // the player has still seen the card they are about to pay for.
    //
    // The face is rendered SERVER-side by the same renderCard the shelf and the
    // pack reveal use. The panel is a chassis around it and composes nothing.
    return logRender(player, {
      type: 'card_mint_open',
      message: `<span class="card-preview">${renderCard({ ...card, series: 1, serial: 0 })}</span>\n`
        + (gaps.length ? `<span class="warning">Before you pay: ${gaps.join('; ')}.</span>\n` : '')
        + `Minting costs <b>₵${MINT_FEE}</b> and freezes this exactly as it stands. `
        + `Type <span class="cmd">mint confirm</span> to strike it.`,
      face: renderCard({ ...card, series: 1, serial: 0 }),
      machineName: machine.name,
      fee: MINT_FEE,
      credits: player.credits || 0,
      handle: player.handle,
      gaps,
      // Everything the quote editor needs. The panel sends `mintquote <line>` and
      // re-reads the card off the server's answer — it never renders a quote it
      // composed itself, because the card it draws must be the card that strikes.
      quote: card.text_blocks.quote,
      quoteIsWritten: !!written && card.text_blocks.quote === written,
      quoteBudget: BUDGET.quote,
      overheard: overheard.slice(0, 6),
    });
  }

  if ((player.credits || 0) < MINT_FEE) return { type: 'error', message: `Minting costs ₵${MINT_FEE}. You have ₵${player.credits || 0}.` };

  const { rows: last } = await query(
    `SELECT minted_at FROM cards WHERE subject_type='player' AND subject_ref=$1 ORDER BY minted_at DESC LIMIT 1`,
    [String(player.id)]
  );
  const lastAt = Number(last[0]?.minted_at || 0) * 1000;
  if (lastAt && Date.now() - lastAt < MINT_COOLDOWN_MS) {
    const days = Math.ceil((MINT_COOLDOWN_MS - (Date.now() - lastAt)) / 86400000);
    return { type: 'error', message: `You minted too recently. The Mint will take you again in ${days} day${days === 1 ? '' : 's'}.` };
  }

  if (!(await adjustCredits(player, -MINT_FEE, undefined, 'cards:mint'))) return { type: 'error', message: `Minting costs ₵${MINT_FEE}. You have ₵${player.credits || 0}.` };
  const zone = getZone(player.current_zone);
  const struck = await insertCard(card, { zoneId: player.current_zone });
  await grant(player.id, struck.id);

  // The staged line has been spent. Leaving it set would silently print the same
  // quote on the next card a week from now, which is the sort of thing nobody
  // notices until it is on two cards.
  pendingQuote.delete(player.id);

  const { date, time } = getGameDateTime();
  broadcast(player.current_zone, { type: 'zone_event', message: `The ${machine.name} chatters, and cuts a card with ${player.handle}'s face on it.` }, player.id);
  return {
    type: 'card_mint_struck',
    face: renderCard({ ...card, series: struck.series, serial: struck.serial }),
    serial: struck.serial,
    series: struck.series,
    credits: player.credits,
    message: `${renderCard({ ...card, series: struck.series, serial: struck.serial })}\n`
      + `<span class="success">Struck № ${String(struck.serial).padStart(4, '0')}, ${date}, ${time}, ${zone?.name || 'here'}. `
      + `It's in the pool now. Somebody will pull you out of a machine.</span>`,
  };
}

// How many unopened sleeves you're carrying. Counts every row rather than one,
// because a sleeve in a bag is still a sleeve — the pack has no reason to care
// which pocket it's in.
async function packsHeld(playerId) {
  const { rows } = await query(
    'SELECT COALESCE(SUM(quantity),0) AS n FROM player_inventory WHERE player_id=$1 AND item_id=$2',
    [playerId, PACK_ITEM]
  );
  return Number(rows[0]?.n) || 0;
}

// A sleeve is no longer fungible: it came off a particular coil and its contents
// were decided there, so it gets its OWN row carrying that identity. One row per
// sleeve is the price of the coil mattering, and it is a cheap price — the row
// holds a single integer, not a card list.
async function giveSleeve(playerId, taken) {
  await query('INSERT INTO player_inventory (id, player_id, item_id, quantity, custom_data) VALUES ($1,$2,$3,1,$4)',
    [randomUUID(), playerId, PACK_ITEM, JSON.stringify({
      seed: taken?.seed ?? null, coil: taken?.coil ?? null, machine: taken?.machine ?? null,
    })]);
}

// Take one sleeve off the pile. Returns null if there wasn't one — the caller
// must not roll anything until this has succeeded, or a failed decrement pays
// out a free pack — otherwise the sleeve's identity, so the tear can rebuild
// exactly the sleeve that came off the coil.
//
// Ordered so SEEDED sleeves go first and, among those, the oldest row: a player
// holding both a pre-coil sleeve and a new one should be spending the one whose
// outcome is already decided, and a queue nobody can see should still be a queue.
async function consumeSleeve(playerId) {
  const { rows } = await query(
    `SELECT id, quantity, custom_data FROM player_inventory
     WHERE player_id=$1 AND item_id=$2
     ORDER BY (custom_data->>'seed') IS NULL, id LIMIT 1`,
    [playerId, PACK_ITEM]
  );
  if (!rows.length) return null;
  // Guarded on the owner and checked: the sleeve can be traded away between the
  // SELECT and here, and an unguarded DELETE tore the new owner's sleeve.
  const spent = Number(rows[0].quantity) > 1
    ? await query('UPDATE player_inventory SET quantity = quantity - 1 WHERE id=$1 AND player_id=$2 AND quantity > 1', [rows[0].id, playerId])
    : await query('DELETE FROM player_inventory WHERE id=$1 AND player_id=$2', [rows[0].id, playerId]);
  if (!spent.rowCount) return null;
  const d = rows[0].custom_data || {};
  // A legacy stacked sleeve (bought before coils meant anything) has no seed and
  // falls back to an unseeded roll. It must not throw, and it must not be worse.
  return { seed: d.seed != null ? Number(d.seed) : null, coil: d.coil || null, machine: d.machine || null };
}

// The odds board the machine prints. Derived from the LIVE pool, so a young pool
// that can't fill an Epic shows that instead of advertising one.
function poolBreakdown(catalogue) {
  const by = {};
  for (const r of RANKS) by[r] = 0;
  for (const c of catalogue) if (by[c.rarity] != null) by[c.rarity]++;
  return by;
}

// `buypack` opens the machine's face rather than transacting: the terminal is a
// thing you stand at and press buttons on, exactly like an ATM, and the panel is
// where the price, the odds board and your own credit balance are legible before
// you commit. `buypack confirm` is the button, and `buypack confirm B2` is the
// button after you've chosen a coil.
//
// The SLOT is the agency. Sealed sleeves are identical and the roll still happens
// at the tear, so choosing a column picks which physical object you walk away
// with, nothing more — which is exactly what a real machine offers and is worth
// stating plainly rather than dressing up as an odds lever.
async function cmdBuyPack(args, raw, player, broadcast) {
  const all = argStr(args).split(/\s+/).filter(Boolean);
  const league = all.map(leagueOfWord).find(Boolean) || null;
  const machine = machineHere(player.current_zone, league);
  if (!machine) return { type: 'error', message: league ? `There's no ${SPORTS[league].short} card machine here.` : "There's no card machine here." };
  if (machine.flags.card_league) return buySportsPack(machine, all.filter(w => !leagueOfWord(w)), player, broadcast);
  if (!isPluggedIn(machine)) return { type: 'error', message: `The ${machine.name}'s window is dark. The glass just shows you the room.` };

  const catalogue = await getPool();
  const day = getGameDateTime().date;
  const words = argStr(args).split(/\s+/).filter(Boolean);
  const confirming = words.some(w => /^(confirm|buy|yes|y)$/i.test(w));
  const asked = words.map(normaliseSlot).find(w => SLOT_CODES.includes(w)) || null;

  const slots = slotsFor(machine, day);
  const stocked = totalLeft(machine, day);

  if (!confirming && !asked) {
    return {
      type: 'cardmach_panel',
      machine: machine.name,
      price: PACK_PRICE,
      scrapValue: SCRAP_VALUE,
      credits: player.credits || 0,
      packs: await packsHeld(player.id),
      slots,
      pool: { total: catalogue.length, byRank: poolBreakdown(catalogue) },
      message: !catalogue.length
        ? `The ${machine.name} lights its window. Every coil reads SOLD OUT: nobody has minted anything yet.`
        : stocked
          ? `The ${machine.name} lights its window. Nine coils, ${stocked} sleeve${stocked === 1 ? '' : 's'} between them: take your pick.`
          : `The ${machine.name} lights its window, and every coil behind the glass is bare. Somebody cleaned it out.`,
    };
  }

  if (!catalogue.length) return { type: 'error', message: `The ${machine.name} is empty. Nobody has minted anything yet.` };

  // Slot resolution before money changes hands, always. A player who names a bare
  // coil must be told so and charged nothing.
  const slot = asked || fullestSlot(machine, day);
  if (!slot) return { type: 'error', message: `Every coil in the ${machine.name} is bare. Come back when it's been filled.` };
  if (asked && slotLeft(machine, day, asked) < 1) {
    return { type: 'error', message: `Coil ${asked} is empty: the price card behind it has faded. Pick another.` };
  }
  if ((player.credits || 0) < PACK_PRICE) return { type: 'error', message: `A sleeve is ₵${PACK_PRICE}. You have ₵${player.credits || 0}.` };
  const taken = takeFromSlot(machine, day, slot);
  if (!taken) {
    return { type: 'error', message: `Coil ${slot} turns, catches, and gives you nothing. Try another.` };
  }

  if (!(await adjustCredits(player, -PACK_PRICE, undefined, 'cards:pack'))) return { type: 'error', message: `A sleeve is ₵${PACK_PRICE}. You have ₵${player.credits || 0}.` };
  await giveSleeve(player.id, { ...taken, machine: machine.name });

  broadcast(player.current_zone, { type: 'zone_event', message: `The ${machine.name} grinds, and drops an Architect Draft sleeve into its tray for ${player.handle}.` }, player.id);
  return {
    type: 'cardmach_vend',
    machine: machine.name,
    slot,
    credits: player.credits,
    packs: await packsHeld(player.id),
    slots: slotsFor(machine, day),
    message: `Coil <b>${slot}</b> turns. The sleeve tips, drops, and the ${machine.name} kicks it into the tray...`
      + `<b>₵${PACK_PRICE}</b> gone, <b>₵${player.credits}</b> left. `
      // The offer, in the log as well as on the panel: a player who bought by
      // typing never sees the cabinet's button, and "you may open it now" is the
      // whole point of the sleeve being a thing you carry rather than a payout.
      + `Tear it now or keep it sealed: <span class="action-link cmd" data-action="cmd" data-cmd="openpack">openpack</span>.`,
  };
}

// Tearing one.
//
// WHAT IS DECIDED WHERE, because the split is the whole design:
//
//   The COIL decides the sleeve's QUALITY. Its seed was fixed when the sleeve was
//   loaded, so the third sleeve down B2 is a specific sleeve and taking it gets
//   you what was in it. A player's physical choice therefore has real input on
//   the result, which is the entire point of letting them choose.
//
//   The POOL, at tear time, decides WHOSE FACES fill those ranks. That is what
//   keeps a sleeve from going stale in your coat: a legendary bought last month
//   is still a legendary, but it can pay out somebody who minted yesterday.
//
// The seed never leaves the server and is never sent to the client, so a sealed
// sleeve still can't be read, and it still can't be traded with known contents —
// nobody, including its owner, knows what is in it until it is torn.
async function cmdOpenPack(args, raw, player, broadcast) {
  // `openpack deadball` / `openpack puck` tears a league sleeve. Bare `openpack` tears a
  // Draft sleeve if there is one, else whichever league sleeve you're carrying.
  const league = argStr(args).split(/\s+/).map(leagueOfWord).find(Boolean) || null;
  if (league) return openSportsPack(league, player, broadcast);
  if (!(await packsHeld(player.id))) {
    const held = await heldSportsLeague(player.id);
    if (held) return openSportsPack(held, player, broadcast);
  }
  let catalogue = await getPool();
  if (!catalogue.length) return { type: 'error', message: "The pool is empty. There's nothing in the sleeve to be." };
  const sleeve = await consumeSleeve(player.id);
  if (!sleeve) {
    return { type: 'error', message: `You have no unopened sleeves. They come out of a card machine: ₵${PACK_PRICE} a go.` };
  }

  // A sleeve with no seed is one bought before coils meant anything. It rolls
  // fresh rather than failing, and is neither better nor worse for it.
  const rand = sleeve.seed != null ? mulberry32(sleeve.seed) : Math.random;
  // Hot or not was decided at the coil along with everything else, on its own
  // stream so asking the question doesn't change the answer to the next one.
  const hot = sleeve.seed != null ? isHotSeed(sleeve.seed) : Math.random() < HOT_CHANCE;
  const ranks = rollSleeve(rand, hot ? HOT_RANK_WEIGHT : RANK_WEIGHT);
  let picks = ranks.map((rank, i) => pickAtRank(catalogue, rank, i === ranks.length - 1 ? 1 : 0, rand));

  // One read for the whole sleeve, never one per card (architecture.md read
  // tiers) — the reveal wants the full face, and the pool only carries the stub.
  let { rows: full } = await query('SELECT * FROM cards WHERE id = ANY($1)', [picks.map(p => p.id)]);
  // ⚠ A POOL CACHED BEFORE A RESET NAMES CARDS THAT ARE GONE (scripts/oneshots/archideck-reset.mjs runs beside a
  // live server). One missing face means the cache is stale: read the pool again and deal the same ranks from it.
  if (new Set(full.map((r) => r.id)).size < new Set(picks.map((p) => p.id)).size) {
    invalidatePool();
    catalogue = await getPool();
    if (!catalogue.length) return { type: 'error', message: "The pool is empty. There's nothing in the sleeve to be." };
    const again = sleeve.seed != null ? mulberry32(sleeve.seed) : Math.random;
    rollSleeve(again, hot ? HOT_RANK_WEIGHT : RANK_WEIGHT);
    picks = ranks.map((rank, i) => pickAtRank(catalogue, rank, i === ranks.length - 1 ? 1 : 0, again));
    ({ rows: full } = await query('SELECT * FROM cards WHERE id = ANY($1)', [picks.map(p => p.id)]));
  }
  const byId = new Map(full.map(r => [r.id, r]));

  const cards = [];
  const lines = [];
  let scrapped = 0;
  for (let i = 0; i < picks.length; i++) {
    const qty = await grant(player.id, picks[i].id);
    const dupe = qty > 1;
    if (dupe) scrapped += SCRAP_VALUE;
    const row = byId.get(picks[i].id);
    const hit = i === picks.length - 1;
    cards.push({
      id: picks[i].id,
      name: picks[i].subject_name,
      subject_type: picks[i].subject_type,
      rarity: picks[i].rarity,
      hit, dupe,
      // The face is rendered SERVER-side from the same renderCard the shelf uses,
      // so the card you flip over in the reveal and the card you read later can
      // never drift apart.
      face: row ? renderCard(row) : '',
    });
    lines.push(`<span class="card-pull card-pull-${picks[i].rarity}${hit ? ' card-pull-hit' : ''}" data-delay="${i}">`
      + `${rankSpan(picks[i].rarity)} <span class="card-pull-name">${picks[i].subject_name}</span> `
      + `<span class="text-dim">${picks[i].subject_type}</span>`
      + (dupe ? ` <span class="card-dupe">DUPE ₵${SCRAP_VALUE}</span>` : '')
      + `</span>`);
  }

  broadcast(player.current_zone, { type: 'zone_event', message: hot
    ? `${player.handle} tears open a foil sleeve, and the foil comes off GOLD.`
    : `${player.handle} tears open a foil sleeve.` }, player.id);
  // The reveal is a cinematic; the pull itself is in `message` below, which is why
  // this file already says "the overlay is the show, never the record". That makes
  // it safe to suppress at the bottom Display Mode rung — the player still gets
  // every card, in the log, in full. Nothing is lost but the animation.
  return logRender(player, {
    type: 'cardpack_open',
    cards,
    scrapValue: SCRAP_VALUE,
    scrapped,
    // Provenance, printed on the sealed sleeve in the reveal. It is the only
    // thing tying an outcome back to a choice, and it is what makes a player
    // start to believe things about particular coils — which is the folklore the
    // whole feature is for. It reveals nothing: the coil is where the sleeve came
    // from, not a readout of what is in it.
    coil: sleeve.coil,
    machine: sleeve.machine,
    hot,
    packs: await packsHeld(player.id),
    // The text log is the fallback, and it is NOT optional: a player who closes
    // the overlay mid-reveal, or whose client is old enough not to know the type,
    // still has to be able to read what they pulled.
    message: `<span class="card-sleeve" data-count="${cards.length}">`
      + (hot ? `<span class="card-hot">HOT RUN: the foil under the foil is gold. Triple weight on epic and legendary.</span>` : '')
      + `<span class="card-tear">The sleeve tears. <b>${cards.length}</b> cards.`
      + (sleeve.coil ? ` <span class="text-dim">Coil ${sleeve.coil}${sleeve.machine ? `, ${sleeve.machine}` : ''}.</span>` : '')
      + `</span>`
      + lines.join('')
      + `</span>`
      + (scrapped ? `\n<span class="text-dim">Dupes in there: <span class="cmd">scrap</span> them for ₵${scrapped}.</span>` : ''),
  });
}

async function cmdCards(args, raw, player) {
  const filter = argStr(args).toLowerCase();
  const { rows } = await query(
    `SELECT c.*, h.qty FROM card_holdings h JOIN cards c ON c.id = h.card_id
     WHERE h.player_id=$1 ORDER BY c.series, c.serial`,
    [player.id]
  );
  if (!rows.length) return { type: 'output', message: `You have no cards. A sleeve is ₵${PACK_PRICE} from any card machine.` };

  // `cards <name>` reads one card in full; bare `cards` lists the shelf.
  if (filter) {
    const hit = rows.find(r => r.subject_name.toLowerCase().includes(filter));
    if (!hit) return { type: 'error', message: `Nothing on your shelf matches "${filter}".` };
    return { type: 'output', message: renderCard(hit) };
  }

  const byRank = {};
  for (const r of rows) (byRank[r.rarity] ||= []).push(r);
  const order = [...RANKS].reverse().concat('architect');
  const out = [`<span class="card-shelf-head">Your shelf: ${rows.length} card${rows.length === 1 ? '' : 's'}</span>`];
  for (const rank of order) {
    const set = byRank[rank];
    if (!set?.length) continue;
    out.push(`<span class="card-shelf-row">${rankSpan(rank)} ` + set.map(r =>
      `<span class="action-link" data-action="cards" data-target="${r.subject_name}" title="Read this card">${r.subject_name}</span>${r.qty > 1 ? `<span class="text-dim">×${r.qty}</span>` : ''}`
    ).join(', ') + `</span>`);
  }
  return { type: 'output', message: out.join('\n') };
}

async function cmdScrap(args, raw, player) {
  const machine = mintHere(player.current_zone);
  if (!machine) return { type: 'error', message: 'Scrapping is done at a mint terminal, not in the street.' };
  const { rows } = await query(
    `SELECT h.card_id, h.qty, c.subject_name FROM card_holdings h JOIN cards c ON c.id=h.card_id
     WHERE h.player_id=$1 AND h.qty > 1`,
    [player.id]
  );
  if (!rows.length) return { type: 'output', message: 'Nothing doubled up. Your shelf is already clean.' };

  let total = 0;
  for (const r of rows) {
    const extra = r.qty - 1;
    total += extra * SCRAP_VALUE;
    await query('UPDATE card_holdings SET qty=1 WHERE player_id=$1 AND card_id=$2', [player.id, r.card_id]);
  }
  await adjustCredits(player, total, undefined, 'cards:scrap');
  return { type: 'output', message: `The ${machine.name} eats ${rows.length} stack${rows.length === 1 ? '' : 's'} of duplicates and pays out <b>₵${total}</b>.` };
}

// ── striking the world (admin / series open) ───────────────────────────────────
// Sweeps world content and cuts a card for every eligible NPC and enemy, so the
// pool is full on day one. Idempotent: a subject already carded in this series is
// skipped, so it is safe to re-run after adding content.
export async function strikeSeries(series = 1) {
  // NPCs come from the boot-loaded, write-funneled world.npcs Map rather than
  // `SELECT * FROM npcs` — that pulled every row's dialogue_tree and
  // behaviour_graph JSONB across the wire to read a name and a description.
  const npcs = [...world.npcs.values()];
  const [{ rows: enemies }, { rows: spawns }, { rows: existing }, { rows: pets }] = await Promise.all([
    query('SELECT * FROM enemies'),
    query('SELECT enemy_id, SUM(max_count) AS max_count, MIN(spawn_weight) AS spawn_weight, COUNT(*) AS zones FROM zone_spawns GROUP BY enemy_id'),
    query('SELECT subject_type, subject_ref FROM cards WHERE series=$1', [series]),
    query('SELECT npc_id, look FROM pets').catch(() => ({ rows: [] })),
  ]);
  const petBy = new Map(pets.map((p) => [p.npc_id, p]));
  const have = new Set(existing.map(r => `${r.subject_type}:${r.subject_ref}`));
  const spawnBy = new Map(spawns.map(s => [s.enemy_id, s]));
  let struck = 0;

  for (const npc of npcs) {
    if (have.has(`npc:${npc.id}`) || npc.flags?.card_exclude) continue;
    if (!String(npc.description || '').trim()) continue;
    const card = buildNpcCard(npc);
    card.spec = { ...(card.spec || {}), photo: npcPhoto(npc, card.rarity, petBy.get(npc.id) || null) };
    await insertCard(card, { series });
    struck++;
  }
  for (const e of enemies) {
    if (have.has(`enemy:${e.id}`) || e.flags?.card_exclude) continue;
    if (!String(e.description || '').trim()) continue;
    const card = buildEnemyCard(e, spawnBy.get(e.id) || {});
    card.spec = { ...(card.spec || {}), photo: enemyPhoto(e, card.rarity) };
    await insertCard(card, { series });
    struck++;
  }
  invalidatePool();
  return struck;
}

// Admin-issued Architect rank. pool_weight 0 — it never rolls and never appears
// in a pack, so it only enters circulation by being traded.
export async function issueArchitect({ handle, epithet, lastSeen, origin, quote }) {
  const { rows } = await query('SELECT * FROM players WHERE LOWER(handle)=LOWER($1)', [handle]);
  if (!rows.length) return { error: 'No such player.' };
  // shot in what they have on as it's issued, like any mint (photo.js)
  const { rows: equipped } = await query('SELECT item_id, layer, condition FROM player_inventory WHERE player_id=$1 AND is_equipped=1', [rows[0].id]);
  const card = {
    subject_type: 'player', subject_ref: String(rows[0].id), subject_name: rows[0].handle,
    body: rows[0].biological_sex === 'female' ? 'female' : 'male', rarity: 'architect', power: 0,
    spec: { issued: true, photo: playerPhoto(rows[0], equipped, 'architect', `architect:${rows[0].id}:${Date.now()}`) },
    text_blocks: { epithet: epithet || 'Architect issue', last_seen: lastSeen || '', origin: origin || '', quote: quote || '' },
  };
  const struck = await insertCard(card, { poolWeight: 0 });
  await grant(rows[0].id, struck.id);
  return { ok: true, ...struck };
}

// ── the machine's panel, on examine ────────────────────────────────────────────
// `furniture.describe`, not `zone.furniturePanel`: the lit product window used to
// be welded into the room description, which meant every look at a shop with a
// machine in it paid for a block of cabinet art nobody asked for. A machine is a
// thing you walk up to. So it lists as ordinary furniture like everything else,
// and the window only opens when you examine it.
//
// Powered, it's a lit window with a working control; unpowered, the same block
// renders dark, so the machine is visibly present and visibly useless rather
// than silently absent.
//
// The control is `data-action="cmd" data-cmd="…"`, which sends the verb verbatim.
// It used to be `data-action="buypack" data-target=""`, and the empty target was
// fatal: the click handler bails on `!action || !target`, so the button did
// nothing at all — the one route the panel advertised was the one that couldn't work.
function cardFurnitureDescribe(f) {
  const isMachine = !!f?.flags?.vends_packs;
  const isMint = !!f?.flags?.card_mint;
  if (!isMachine && !isMint) return undefined;
  const live = isPluggedIn(f);

  if (!live) {
    return `<span class="cardmach cardmach-dead${isMint ? ' cardmach-mint' : ''}">`
      + `<span class="cardmach-top"><span class="cardmach-pwr">○ DARK</span></span>`
      + `<span class="cardmach-win cardmach-off">no power: ${isMachine ? '\nthe glass just shows you the room' : ''}</span>`
      + `</span>`;
  }

  // The lit product window used to be drawn HERE, in the log. It isn't any more:
  // the machine's face is the panel (`flags.click_cmd: buypack` opens it straight
  // from the room list), so examine leaves one line and the way in. Two drawings
  // of the same cabinet, one of them scrollable, was one too many.
  if (isMachine) {
    const lg = SPORTS[f.flags.card_league];
    return `<span class="cardmach">`
      + `<span class="cardmach-top"><span class="cardmach-pwr">● PWR</span></span>`
      + `<span class="action-link cardmach-buy" data-action="cmd" data-cmd="${lg ? `buypack ${lg.screen}` : 'buypack'}" title="Step up to the machine">PICK A COIL · ₵${lg ? SPORTS_PACK_PRICE : PACK_PRICE} A SLEEVE</span>`
      + `</span>`;
  }
  return `<span class="cardmach cardmach-mint">`
    + `<span class="cardmach-top"><span class="cardmach-pwr">● READY</span></span>`
    + `<span class="cardmach-win">Strike your own card: ₵${MINT_FEE}\nOne every 7 days. Frozen at the moment you pay.</span>`
    + `<span class="action-link cardmach-buy" data-action="cmd" data-cmd="mint" title="Preview your card">PREVIEW · FREE</span>`
    + `</span>`;
}

// ── dev-panel API ──────────────────────────────────────────────────────────────
// Admin-only. Edits CARDS, never subjects: the NPC overrides (flags.card_quote,
// card_note, card_rarity) live on the NPC row and are edited in the NPCs panel,
// so there is one home per entity.
export const routePrefix = '/cards';

export async function routeHandler(path, method, body, auth) {
  if (!auth || auth.role !== 'admin') return { status: 403, body: { error: 'Admin access required' } };

  if (path === '/cards' && method === 'GET') {
    const { rows } = await query(
      `SELECT c.*, (SELECT COALESCE(SUM(qty),0) FROM card_holdings h WHERE h.card_id=c.id) AS held
       FROM cards c ORDER BY c.series, c.serial`
    );
    // The budgets travel with the payload so the panel's character counters and
    // the builder can never drift apart.
    return { status: 200, body: { cards: rows, budgets: BUDGET, ranks: [...RANKS, 'architect'] } };
  }

  if (path === '/cards/strike' && method === 'POST') {
    const struck = await strikeSeries(Number(body?.series) || 1);
    return { status: 200, body: { ok: true, struck } };
  }

  if (path === '/cards/architect' && method === 'POST') {
    const r = await issueArchitect(body || {});
    return r.error ? { status: 400, body: r } : { status: 200, body: r };
  }

  const one = path.match(/^\/cards\/(\d+)$/);
  if (one && method === 'PUT') {
    const id = Number(one[1]);
    const { rows } = await query('SELECT * FROM cards WHERE id=$1', [id]);
    if (!rows.length) return { status: 404, body: { error: 'No such card' } };
    const cur = rows[0];
    const blocks = { ...(cur.text_blocks || {}), ...(body?.text_blocks || {}) };
    // Refuse an over-budget block here rather than letting it reach a card. The
    // panel shows the counters; this is the backstop.
    for (const [k, cap] of [['last_seen', BUDGET.lastSeen], ['origin', BUDGET.origin], ['quote', BUDGET.quote], ['epithet', BUDGET.epithet]]) {
      if (blocks[k] && String(blocks[k]).length > cap) {
        return { status: 400, body: { error: `${k} is ${String(blocks[k]).length} characters; the budget is ${cap}. Cut a whole clause, don't trim one.` } };
      }
    }
    const rarity = body?.rarity && [...RANKS, 'architect'].includes(body.rarity) ? body.rarity : cur.rarity;
    const weight = body?.pool_weight != null ? Number(body.pool_weight) : cur.pool_weight;
    await query('UPDATE cards SET text_blocks=$1, rarity=$2, pool_weight=$3 WHERE id=$4',
      [JSON.stringify(blocks), rarity, weight, id]);
    invalidatePool();
    return { status: 200, body: { ok: true } };
  }

  if (one && method === 'DELETE') {
    await query('DELETE FROM cards WHERE id=$1', [Number(one[1])]);
    invalidatePool();
    return { status: 200, body: { ok: true } };
  }

  // Rebuild a card's text from its source row — for when content changed after
  // the card was struck.
  const rederive = path.match(/^\/cards\/(\d+)\/rederive$/);
  if (rederive && method === 'POST') {
    const id = Number(rederive[1]);
    const { rows } = await query('SELECT * FROM cards WHERE id=$1', [id]);
    if (!rows.length) return { status: 404, body: { error: 'No such card' } };
    const c = rows[0];
    let rebuilt = null;
    if (c.subject_type === 'npc') {
      const npc = world.npcs.get(c.subject_ref);
      if (npc) rebuilt = buildNpcCard(npc);
    } else if (c.subject_type === 'enemy') {
      const [r, s] = await Promise.all([
        query('SELECT * FROM enemies WHERE id=$1', [c.subject_ref]),
        query('SELECT SUM(max_count) AS max_count, MIN(spawn_weight) AS spawn_weight, COUNT(*) AS zones FROM zone_spawns WHERE enemy_id=$1', [c.subject_ref]),
      ]);
      if (r.rows.length) rebuilt = buildEnemyCard(r.rows[0], s.rows[0] || {});
    }
    if (!rebuilt) return { status: 400, body: { error: 'Only NPC and enemy cards can be re-derived: a player card is a frozen moment and has no live source.' } };
    await query('UPDATE cards SET text_blocks=$1, spec=$2, power=$3 WHERE id=$4',
      [JSON.stringify(rebuilt.text_blocks), JSON.stringify(rebuilt.spec), rebuilt.power, id]);
    invalidatePool();
    return { status: 200, body: { ok: true, text_blocks: rebuilt.text_blocks } };
  }

  return null;
}

export const hooks = {
  'player.say': onSay,
  'furniture.describe': cardFurnitureDescribe,
  // a pack machine on the Room Stage's card: the coil picker for its league (`buypack puck`), as its face opens it
  'furniture.acts': (f) => (f?.flags?.vends_packs ? [{ verb: 'buypack', cmd: SPORTS[f.flags.card_league] ? `buypack ${SPORTS[f.flags.card_league].screen}` : 'buypack' }] : undefined),
};

// Declaration-only (handler: null) — the verbs are registered as ordinary
// commands above; these entries exist so examine's Actions row and the mobile
// smart bar know a machine affords them. A flag-VALUE gate is exactly what
// requiredFlag does, so the note that availableActions couldn't surface these
// no longer holds.
export const specializedActions = [
  { verb: 'buypack', requiredFlag: 'vends_packs', handler: null },
  { verb: 'mint',    requiredFlag: 'card_mint',   handler: null },
  { verb: 'scrap',   requiredFlag: 'card_mint',   handler: null },
];

// ── catalogues (catalogue.js) ──────────────────────────────────────────────────
// A card machine sells the binder too: `catalogue buy` at one, ₵400, into your inventory empty.
const CATALOGUE_PRICE = 400;
const catalogueVerbs = makeCatalogueVerbs({ renderCard, invalidatePool });
async function cmdCatalogueOrBuy(args, raw, player, broadcast) {
  if (!/^(buy|purchase)$/i.test(String(args?.[0] || ''))) return catalogueVerbs.cmdCatalogue(args, raw, player, broadcast);
  const machine = machineHere(player.current_zone);
  if (!machine) return { type: 'error', message: 'Catalogues come out of a card machine, the same as sleeves.' };
  if (!isPluggedIn(machine)) return { type: 'error', message: `The ${machine.name} is dark.` };
  if (!(await adjustCredits(player, -CATALOGUE_PRICE, undefined, 'cards:catalogue'))) return { type: 'error', message: `A catalogue is ₵${CATALOGUE_PRICE}. You have ₵${player.credits || 0}.` };
  await giveItemById(player.id, CATALOGUE_ITEM, 1, { stack: false, customData: { cards: [] } });
  return { type: 'output', message: `The ${machine.name} drops a clear plastic catalogue into the tray: six pages, fifty-four pockets, all empty. <span class="cmd">catalogue add</span> a card to start it.` };
}

export const commands = {
  catalogue: cmdCatalogueOrBuy,
  catalog: cmdCatalogueOrBuy,
  thumb: catalogueVerbs.cmdThumb,
  mint: cmdMint,
  mintquote: cmdMintQuote,
  cards: cmdCards,
  buypack: cmdBuyPack,
  sleeve: cmdBuyPack,
  openpack: cmdOpenPack,
  tear: cmdOpenPack,
  scrap: cmdScrap,
};

export const _test = { getPool, invalidatePool, insertCard, grant, BUDGET, PACK_PRICE, SCRAP_VALUE };
