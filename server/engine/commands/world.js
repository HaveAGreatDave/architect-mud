import { query, logActivity } from '../../models/db.js';
import { setFlags, evictPlayerFlags } from '../flags.js';
import { getZone, getZoneEnemies, getZoneNpcs, getZonePlayers, getDoorForExit, doorOnLink, getZoneDoors, spawnEnemySync, world, getApartment, updateFurniture, getZoneFurniture, getFurnitureById } from '../world.js';
import { ilike } from '../furniture-match.js';
import { getLockTagPublic, lockCanHack, lockNoun } from './doors.js';
import { isApartmentZone, getBuildingName, releaseApartment, findNearestVacantApartment, rehomeNpc, clearNpcResidence } from '../apartments.js';
import { sendToPlayer } from '../messaging.js';
import { getZonePowerStatus, recomputePower, recalcZoneLoad, syncZoneLighting, getGeneratorLoad } from '../environment.js';
import { getPlayerSkills, SKILLS } from '../skills.js';
import { loggedPanelsSync } from '../presentation.js';
import { describeZone } from './describe.js';
import { getMinimapData, addPlayerToZone, removePlayerFromZone, removeLivePlayer, resolveLanding } from '../world.js';
import { allExits, exitTargets } from '../exits.js';
import { isDreamZone, dreamObjectsAt, presenceAt, bodyTell, markObjectSeen, noteDreamProgress } from '../dreamscape.js';
import { getTransform, findTransformByName, isTransformed, applyNpcTransforms } from '../phantoms.js';
import { getSoundReach, isNoisy } from '../sounds.js';
import { conditionLine } from '../durability.js';
import { statCost, raiseStat, RAISABLE_STATS, getNetXp, maxHpForEndurance } from '../ip.js';
import { ensureTunables } from '../tunables.js';
import { physicalDescription, soilDescription, randomAppearance } from '../appearance.js';
import { isMisActive } from '../mis.js';
import { escapeHtml } from '../html.js';
import { itemVerbs } from '../itemActions.js';
import { logRender } from '../minigame.js';
import { getHelpTopic, listHelpTopics } from '../help.js';
import '../help-topics.js';
import '../help-senses.js';
import { genericFurnitureLinks, furnitureVerbs, verbTarget } from '../furnitureActions.js';
import { escAttr } from '../text.js';
import { statusLabels, applyEffect } from '../effects.js';
import { resolve as siftResolve, createSelectionState, formatSelectionPage } from '../sift.js';
import { carryCapacity, formatWeight, freshnessLine } from './inventory.js';
import { fireHook, gatherHook, gatherHookSync } from '../plugins.js';
import { emit } from '../events.js';
import { zoneAir } from '../bodily.js';
import { conditionReport } from '../condition.js';
import { acuityFor, perceptionBand, perceive, acuityNote, wouldOverload, EXTREME, OVERLOAD_STATUS, overloadText, SENSES, DOMINANT_FLAG, SECOND_FLAG } from '../senses.js';
import { creatureFilthSmells, bodyOdourSelf } from '../hygiene.js';
import { getMutations } from '../mutations.js';
import { cap, withArticle } from '../util.js';
import { npcMoodOf } from '../npc-mood.js';
import { moodTell } from '../../../client/shared/expressions.js';
import { summerLayers } from '../../../client/shared/summer-wear.js';
import { isAnimal } from './social.js';
import { wornLayers } from '../../../client/shared/work-wear.js';

// Naked body descriptions shown when every clothing layer is peeled. Split by sex
// and gated by the viewer's MIS opt-in: MIS-off gets a plain "they're naked" line,
// MIS-on gets an explicit one. tame[i] and graphic[i] describe the SAME body, so a
// given NPC reads consistently in either mode. The variant is chosen by a stable
// hash of the NPC id, so repeated looks at the same NPC always show the same line.
const NAKED_DESC = {
  female: {
    tame: [
      (n) => `${n} is completely naked, standing bare and unselfconscious.`,
      (n) => `${n} wears nothing at all, skin cool under the light.`,
      (n) => `${n} is stripped down to nothing, arms loose at their sides.`,
      (n) => `${n} stands fully nude, unbothered by the exposure.`,
      (n) => `${n} is naked as the day they were born.`,
    ],
    graphic: [
      (n) => `${n} is completely naked: full breasts, stiff nipples, a neat thatch of hair between their thighs.`,
      (n) => `${n} wears nothing at all, heavy breasts swaying, hips bare down to the smooth curve of their sex.`,
      (n) => `${n} is stripped down to nothing, soft breasts and a flat stomach above the shadow of hair at their thighs.`,
      (n) => `${n} stands fully nude, nipples tight in the cool air, thighs parting on a glimpse of everything.`,
      (n) => `${n} is naked as the day they were born, breasts and bare cunt on open display.`,
    ],
  },
  male: {
    tame: [
      (n) => `${n} is completely naked, not a stitch on them.`,
      (n) => `${n} wears nothing at all, standing entirely unbothered.`,
      (n) => `${n} is stripped down to nothing, arms loose at their sides.`,
      (n) => `${n} stands fully nude, exposed and indifferent to it.`,
      (n) => `${n} is naked as the day they were born.`,
    ],
    graphic: [
      (n) => `${n} is completely naked: broad chest, a trail of hair down a flat stomach, cock hanging heavy between their thighs.`,
      (n) => `${n} wears nothing at all, everything on display, soft and uncut against one thigh.`,
      (n) => `${n} is stripped down to nothing, bare from the chest to the blunt weight of their cock.`,
      (n) => `${n} stands fully nude, muscle and old scars and a thick length swinging as they shift.`,
      (n) => `${n} is naked as the day they were born, cock and balls out in the open air.`,
    ],
  },
};

// Stable non-negative hash of a string, so an NPC's naked-line variant never
// changes between looks.
function stableHash(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h);
}

function nakedDescLine(npc, viewer) {
  const bucket = NAKED_DESC[npc.sex === 'female' ? 'female' : 'male'];
  const pool = bucket[viewer && isMisActive(viewer) ? 'graphic' : 'tame'];
  const idx = stableHash(npc.id || npc.name || '') % pool.length;
  return pool[idx](npc.name);
}

// Descriptive layered clothing for NPCs. `flags.clothing_layers` is an authored,
// ordered outfit (outermost → innermost). Runtime `_clothingPeeled` (in-memory,
// e.g. managed by the strippers plugin as tips escalate) is how many outer layers
// are currently off. Others see only the outermost still-on garment — or, once
// every layer is peeled, a sex- and MIS-appropriate naked description. NPCs
// without the flag get no line at all (their static description covers them).
// What they've changed into follows what the Room Stage dresses them in (`npc.dressedFor`, sync: plugins/roomstage
// occasionOf): at home the coat or the work tabard is off, and in bed or the shower they're down to the last layer.
const OUTERWEAR = /\b(?:coat|jacket|duster|parka|anorak|mac|raincoat|oilskin|trench|overcoat|greatcoat|blazer|bomber|body-?warmer|gilet|tabard|hi-?vis|apron|smock|poncho|cloak|cape|robes?|uniform|vest|waistcoat|overalls|coveralls?|scarf|gloves)\b/i;
function npcClothingLine(npc, viewer) {
  // on a warm day the coats and sweaters come off (client/shared/summer-wear.js); never while peeled
  // in work clothes on shift (client/shared/work-wear.js), then on a warm day the coats and sweaters come off
  const layers = summerLayers(npc, wornLayers(npc));
  if (!layers || !layers.length) return '';
  const peeled = Math.max(0, Math.min(layers.length, npc._clothingPeeled || 0));
  const visible = layers.slice(peeled);
  if (!visible.length) return `\n<span class="text-dim">${nakedDescLine(npc, viewer)}</span>`;
  let occ = null;
  try { occ = gatherHookSync('npc.dressedFor', npc)[0] || null; } catch { occ = null; }
  if ((occ === 'sleep' || occ === 'bath') && visible.length > 1) {
    const where = occ === 'bath' ? 'in the shower' : npc.posture === 'lying' ? 'in bed' : 'undressed for bed';
    return `\n<span class="text-dim">${npc.name} is ${where}, down to ${visible[visible.length - 1]}.</span>`;
  }
  // off duty at home, whatever goes over the top comes off, as long as something's left under it
  const under = occ === 'home' ? visible.findIndex((l) => !OUTERWEAR.test(l)) : 0;
  return `\n<span class="text-dim">${npc.name} is wearing ${visible[under > 0 ? under : 0]}.</span>`;
}

export async function cmdStats(player) {
  const { rows } = await query('SELECT * FROM players WHERE id=$1', [player.id]);
  const p = rows[0];
  if (!p) return { type:'error', message:"Couldn't load stats." };
  const { total, net } = await getNetXp(player.id);

  const playerSkills = await getPlayerSkills(player.id);
  const STAT_ABBR = { stat_brawn:'BRW', stat_reflexes:'REF', stat_brains:'BRN', stat_cool:'COO', stat_endurance:'END', stat_senses:'SEN' };
  const skillGroups = ['combat','survival','tech','social','arcane'].map(cat => ({
    category: cat,
    skills: Object.values(SKILLS).filter(s => s.category === cat)
      .map(s => ({
        name: s.name,
        level: playerSkills[s.id]?.level || 0,
        stats: s.stats.map(c => STAT_ABBR[c] || c),
      })),
  }));

  const statusFlags = [];
  if (player.sleeping) statusFlags.push('Asleep');
  if (player.healOverTime?.length) statusFlags.push(`Healing (${player.healOverTime.reduce((s,h)=>s+h.perTick*h.ticksRemaining,0)} HP over ${Math.max(...player.healOverTime.map(h=>h.ticksRemaining))}m)`);
  if (player.wellFedUntil && Date.now() < player.wellFedUntil) statusFlags.push('Well-Fed');
  if (player.hydratedUntil && Date.now() < player.hydratedUntil) statusFlags.push('Hydrated');
  if (p.covered_in_blood) statusFlags.push('Covered in blood');
  // Condition penalties are invisible otherwise: a player whose sheet says REF 6
  // and who is rolling at 4 deserves to be told which part of being cold, hungry
  // or parched is doing it to them.
  for (const c of conditionReport(player)) {
    // A non-stat impairment (a refused run, slowed recovery) carries a label
    // instead of a stat, and has no number to show.
    statusFlags.push(c.stat
      ? `${STAT_ABBR[c.stat] || c.stat} −${c.penalty} (${c.why})`
      : `${c.label} (${c.why})`);
  }
  statusFlags.push(...statusLabels(player));

  // ── The written sheet ──────────────────────────────────────────────────────
  // `stats` had NO log presence at all: it opened a sidebar panel and put nothing
  // in the log, so at the bottom Display Mode rung the command silently did
  // nothing. That is the exact failure the ladder's own rule names — "if a
  // system's record doesn't reach the log, that rung isn't done for it" — and a
  // character sheet is not an optional flourish, it is the sheet.
  //
  // Deliberately NOT the panel redrawn in box characters. This rung's audience is
  // a screen reader, and a two-column ASCII grid is read as a stream of numbers
  // with their labels torn off. Short labelled lines instead, one fact each, in
  // the order somebody would ask for them.
  const skillLines = skillGroups
    .map(g => {
      const known = g.skills.filter(s => s.level > 0);
      if (!known.length) return null;
      return `<span class="text-dim">${g.category}:</span> ${known.map(s => `${s.name} ${s.level}`).join(', ')}`;
    })
    .filter(Boolean);

  const sheet = [
    `<span class="stats-handle">${p.handle}</span> — ${p.archetype || 'No Archetype'}`,
    '',
    `<span class="text-dim">Brawn</span> ${p.stat_brawn}  ·  <span class="text-dim">Reflexes</span> ${p.stat_reflexes}  ·  <span class="text-dim">Brains</span> ${p.stat_brains}`,
    `<span class="text-dim">Cool</span> ${p.stat_cool}  ·  <span class="text-dim">Endurance</span> ${p.stat_endurance}  ·  <span class="text-dim">Senses</span> ${p.stat_senses}`,
    '',
    `<span class="text-dim">Carrying capacity:</span> ${formatWeight(carryCapacity(p))}`,
    `<span class="text-dim">Credits:</span> <span style="color:var(--yellow)">${p.credits}₵</span>`,
    `<span class="text-dim">XP:</span> ${Math.floor(net)} unspent of ${total} earned  ·  <span class="text-dim">next stat costs</span> ${statCost(0)}`,
    '',
    statusFlags.length
      ? `<span class="text-dim">Condition:</span> ${statusFlags.join('; ')}`
      : `<span class="text-dim">Condition:</span> nothing wrong with you.`,
    ...(skillLines.length ? ['', '<span class="text-dim">Skills</span>', ...skillLines] : []),
    '',
    `<span class="text-dim">RAISE &lt;stat&gt; to spend XP. SKILLS for the full list.</span>`,
  ].join('\n');

  return logRender(player, {
    type: 'stats',
    message: sheet,
    stats: {
      handle: p.handle,
      archetype: p.archetype || 'No Archetype',
      brawn: p.stat_brawn, reflexes: p.stat_reflexes, brains: p.stat_brains,
      cool: p.stat_cool, endurance: p.stat_endurance, senses: p.stat_senses,
      carry: formatWeight(carryCapacity(p)),
      net_xp: Math.floor(net), total_xp: total, credits: p.credits,
      stat_cost: statCost(0),
      created_at: p.created_at,
      skills: skillGroups,
      status: statusFlags,
      // Sync and query-free (hydrated at login), so this costs the sheet nothing.
      // Additive field: a client that predates it simply renders no section.
      mutations: getMutations(p).map(e => ({
        name: e.mutation.name,
        expression: e.expression,
        band: e.band,
        visibility: e.visibility,
        chosen: e.source === 'mutagen',
      })),
    },
    player: p,
  });
}

export async function cmdSkills(player) {
  // The live player object already carries the six stat_* columns — the only
  // fields this panel reads — so no row refetch.
  const p = player;
  const playerSkills = await getPlayerSkills(player.id);
  const STAT_LABEL = { stat_brawn:'BRW', stat_reflexes:'RFL', stat_brains:'BRN', stat_cool:'COO', stat_endurance:'END', stat_senses:'SEN' };

  const groups = ['combat','survival','tech','social','arcane'].map(cat => ({
    category: cat,
    skills: Object.values(SKILLS).filter(s => s.category === cat).map(s => {
      const ip = playerSkills[s.id]?.ip || 0;
      const level = Math.floor(ip / 100);
      const statBonus = Math.floor(s.stats.reduce((sum, c) => sum + (p[c] || 0), 0) / s.stats.length);
      const buff = 0;
      return {
        name: s.name,
        desc: s.desc,
        stats: s.stats.map(c => STAT_LABEL[c] || c),
        ip,
        ipValue: (ip / 100).toFixed(2),
        level,
        statBonus,
        buff,
        final: level + statBonus + buff,
      };
    }),
  }));

  // Safe to branch in here, unlike cmdGear: `skills` has exactly one caller (the
  // verb below) and the tablet's Skills app builds its own screen rather than
  // reusing this. ⚠ If anything ever DOES start reading `.groups` off this, move
  // the branch out to the verb the way gearReply in commands/inventory.js does —
  // a data function that sometimes returns prose breaks its other caller silently.
  if (loggedPanelsSync(player)) return { type: 'output', message: renderSkillsText(groups) };
  return { type:'skills', groups };
}

// `skills` at the log rung used to return a payload with no `message` at all, so
// the command produced SILENCE — worse than any amount of log spam, and a direct
// breach of the ARIA contract in docs/systems-display-mode.md ("if a system's
// record doesn't reach the log, that rung isn't done for it"). Every sibling sheet
// — stats, mutations, augments, mastery — had a text form; these did not.
//
// Skills with no investment and no bonus are omitted. A skill list is read to
// answer "what am I good at", and forty rows of zero answer it worse than the
// dozen that are actually true of you; `skills all` is not offered because the
// full catalogue is what the tablet page is for.
function renderSkillsText(groups) {
  const out = ['<span class="help-header">SKILLS</span>'];
  for (const g of groups) {
    const rows = g.skills.filter(s => s.ip > 0 || s.final > 0);
    if (!rows.length) continue;
    out.push(`\n<span class="help-category">${String(g.category).toUpperCase()}</span>`);
    for (const s of rows) {
      const bits = [`level ${s.level}`];
      if (s.statBonus) bits.push(`${s.statBonus >= 0 ? '+' : ''}${s.statBonus} from stats`);
      if (s.buff) bits.push(`${s.buff >= 0 ? '+' : ''}${s.buff} buff`);
      out.push(`  ${String(s.name).padEnd(18)}${String(s.final).padStart(3)}  <span class="text-dim">(${bits.join(', ')})</span>`);
    }
  }
  if (out.length === 1) out.push('\n<span class="text-dim">Nothing practised yet. Skills rise by using them.</span>');
  return out.join('\n');
}

const BODY_SLOTS = ['head','torso','hands','legs','feet'];

const STAIN_DESCS = {
  dirt: {
    self: [
      (item) => `Your ${item} is caked with dirt from the ground you've been turning over.`,
      (item) => `There's earth ground into your ${item}. It'll take a wash.`,
    ],
    other: [
      (item) => `Their ${item} is caked with dirt. They've been on their knees in something.`,
      (item) => `There's earth ground into their ${item}, like they've been digging.`,
    ],
  },
  blood: {
    self: [
      (item) => `Your ${item} is smeared with blood. Most of it isn't yours.`,
      (item) => `Your ${item} has blood on it. The butchering didn't go cleanly.`,
      (item) => `There are dark stains across your ${item}. Occupational hazard.`,
      (item) => `Your ${item} is marked with blood. You've been at work.`,
    ],
    other: [
      (item) => `Their ${item} is stained with blood. They've been busy.`,
      (item) => `There's dried blood on their ${item}. Nobody asks.`,
      (item) => `Their ${item} bears blood stains. Fresh enough to be interesting.`,
      (item) => `Blood has dried into their ${item}. It wasn't a clean job.`,
    ],
  },
  urine: {
    self: [
      (item) => `Your ${item} has a damp patch that tells a story you'd rather not tell.`,
      (item) => `Your ${item} is stained with what is, let's be honest, urine. Yours.`,
      (item) => `Your ${item} carries the unmistakable evidence of a close call that wasn't close enough.`,
      (item) => `There's a spreading wet stain on your ${item}. The smell confirms your worst suspicions about yourself.`,
    ],
    other: [
      (item) => `Their ${item} is damp in a way that suggests a deeply personal failure.`,
      (item) => `There's a suspicious wet stain on their ${item}. You make a mental note not to ask.`,
      (item) => `Their ${item} bears what appears to be a urine stain. You respect their journey.`,
      (item) => `Something has gone badly wrong with their ${item}. Specifically: a urine situation.`,
    ],
  },
  feces: {
    self: [
      (item) => `Your ${item} is shit stained. A genuine low point in your personal history.`,
      (item) => `Your ${item} is shit stained. Something biological. Something final. Something yours.`,
      (item) => `There's a shit stain on your ${item} that no amount of eye contact will make the other person ignore.`,
      (item) => `Your ${item} is shit stained. The word "compromised" is doing a lot of work here.`,
    ],
    other: [
      (item) => `Their ${item} is shit stained. You weren't prepared for this. Nobody warned you.`,
      (item) => `Their ${item} is shit stained. Something that can't be taken back.`,
      (item) => `Their ${item} is shit stained. You maintain eye contact. You say nothing.`,
      (item) => `There's a shit stain on their ${item} that recontextualizes everything about this encounter.`,
    ],
  },
  ejaculate: {
    self: [
      (item) => `Your ${item} has a sticky white stain on it. You know what it is.`,
      (item) => `There's dried white fluid on your ${item}. Unmistakably sticky.`,
    ],
    other: [
      (item) => `Their ${item} has a sticky white stain on it. You don't comment on it.`,
      (item) => `There's visible dried white fluid on their ${item}. You note it and move on.`,
    ],
  },
  dirt: {
    self: [
      (item) => `Your ${item} is dirt stained. You've been somewhere the ground didn't care about you.`,
      (item) => `Your ${item} is filthy, dirt stained from wherever you've been crawling.`,
    ],
    other: [
      (item) => `Their ${item} is dirt stained. They've been somewhere unpleasant recently.`,
      (item) => `Dirt is ground into their ${item}. The ground won this round.`,
    ],
  },
};

// "Your basic pants IS stained." Half the garments in the game are grammatically
// plural — pants, boxers, trousers, coveralls, briefs, shorts — and every line in
// STAIN_DESCS was written with a singular verb glued to it.
//
// Fixed here rather than in ~70 templates, and by rewriting only the verb that
// sits IMMEDIATELY after the item name, so a later clause ("Most of it isn't
// yours") is never touched and a template written tomorrow gets it for free. The
// plural test is the same one `withArticle` already uses, which is what keeps
// "a dress" and "your boxers" agreeing with each other.
const PLURAL_VERB = { is: 'are', has: 'have', bears: 'bear', looks: 'look', was: 'were', "isn't": "aren't" };

function agreeWithItem(line, itemName) {
  const lastWord = itemName.trim().split(/\s+/).pop();
  if (!/s$/i.test(lastWord) || /ss$/i.test(lastWord)) return line;
  const esc = itemName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return line.replace(
    new RegExp(`(${esc})\\s+(is|has|bears|looks|was|isn't)\\b`, 'gi'),
    (_, name, verb) => {
      const rep = PLURAL_VERB[verb.toLowerCase()] || verb;
      // Preserve the original capitalisation of the verb (nothing starts a
      // sentence with one today, but a template could).
      return `${name} ${verb[0] === verb[0].toUpperCase() ? rep[0].toUpperCase() + rep.slice(1) : rep}`;
    },
  )
    // "...have blood on it" needs the pronoun too. Lower-case "on it" only:
    // several templates open a following sentence with "It wasn't a clean job",
    // where the It is the job, not the garment.
    .replace(/\bon it\b/g, 'on them');
}

function stainDescription(type, itemName, isSelf) {
  const bucket = STAIN_DESCS[type];
  if (!bucket) return agreeWithItem(`${isSelf ? 'Your' : 'Their'} ${itemName} is stained with something unpleasant.`, itemName);
  const pool = isSelf ? bucket.self : bucket.other;
  return agreeWithItem(pool[Math.floor(Math.random() * pool.length)](itemName), itemName);
}

async function describePlayerAppearance(target, isSelf, viewer = null, broadcast = null) {
  const { rows: equipped } = await query(
    `SELECT i.name, i.tags, pi.layer FROM player_inventory pi
     JOIN items i ON i.id = pi.item_id
     WHERE pi.player_id=$1 AND pi.is_equipped=1`,
    [target.id]
  );

  // Count items per slot (for erection layer visibility)
  const layerCounts = {};
  // For each body slot, pick the outermost item (highest pi.layer).
  // Accessories are always all shown, so collect them separately.
  const bySlot = {};
  const accessories = [];
  for (const row of equipped) {
    const slot = row.tags?.slot;
    if (!slot) continue;
    if (slot === 'accessory') {
      accessories.push(row);
      continue;
    }
    layerCounts[slot] = (layerCounts[slot] || 0) + 1;
    const layer = row.layer ?? 0;
    if (!bySlot[slot] || layer > bySlot[slot].layer) {
      bySlot[slot] = { name: row.name, layer, tags: row.tags };
    }
  }

  const handle = target.handle;
  // Player-written (the profile's origin line), and examine renders as HTML.
  const origin = escapeHtml(target.origin_fragment || '');
  const mutated = target.visibly_mutated;

  const bodyPieces = BODY_SLOTS.filter(s => bySlot[s]).map(s =>
    `${withArticle(bySlot[s].name)} on ${isSelf ? 'your' : 'their'} ${s}`
  );
  const weapon = bySlot['weapon_hand'];

  // Physical appearance line (new)
  const physLine = physicalDescription(target, isSelf);

  // No canned filler when blank — an undescribed player (e.g. fresh out of the
  // prologue, before ever using .describe) simply has no origin line at all.
  let msg = origin ? `${origin}\n` : '';
  if (physLine) msg += `${physLine}\n`;
  if (target.posture === 'sitting') {
    const where = target.sittingOn ? `the ${target.sittingOn}` : 'the ground';
    msg += `${isSelf ? 'You are' : `${handle} is`} sitting on ${where}.\n`;
  }
  if (target.posture === 'scavenging') {
    msg += `${isSelf ? 'You are' : `${handle} is`} rummaging around, scavenging the area.\n`;
  }
  if (target.posture === 'butchering') {
    msg += `${isSelf ? 'You are' : `${handle} is`} elbow-deep in a carcass, butchering it.\n`;
  }
  if (target.posture === 'fishing') {
    msg += `${isSelf ? 'You are' : `${handle} is`} fishing, line cast out over the water.\n`;
  }
  if (target.posture === 'mining') {
    msg += `${isSelf ? 'You are' : `${handle} is`} chipping at the rock face, mining the deposit.\n`;
  }
  if (mutated) msg += `<span class="mutation-tag">Something about ${isSelf ? 'you' : 'them'} isn't quite human anymore.</span>\n`;
  if (target.covered_in_blood) msg += `<span style="color:var(--red)">${isSelf ? 'You are' : 'They are'} covered in blood.</span>\n`;

  // Transient appearance notes from plugins (e.g. cannabis red eyes, a wound,
  // a clone's print artifacts). Each contributor returns a line or undefined.
  //
  // ⚠ THIS IS A gatherHook, NOT A fireHook, AND IT HAS TO BE. A body can be
  // stoned AND bleeding AND wrong at the same time; there is no sense in which
  // one of those overwrites the others. It WAS a fireHook — last non-undefined
  // wins — with five registrants (cannabis, consume, drugs, injury, augments),
  // so whichever plugin happened to load last silently ate the rest, and which
  // one that was depended on directory order. Same bug describe.js documents
  // having already fixed for zone.describeRoom. Contributors are unchanged:
  // gatherHook drops undefined for you.
  const notes = (await gatherHook('player.appearanceNotes', { target, viewer, isSelf })).filter(Boolean);
  if (notes.length) msg += `${notes.join('\n')}\n`;

  // MIS gate — used for ejaculate stains and MIS-gated body details below
  const viewerMis = isSelf ? isMisActive(target) : (viewer && isMisActive(viewer));

  // Clothing contamination
  const contamination = target.clothing_contamination || {};
  const stainedSlots = Object.keys(contamination).filter(k => contamination[k] && bySlot[k]);
  if (stainedSlots.length) {
    for (const slot of stainedSlots) {
      const type = contamination[slot];
      if (type === 'ejaculate' && !viewerMis) continue;
      const itemName = bySlot[slot].name;
      const line = stainDescription(type, itemName, isSelf);
      msg += `<span style="color:var(--yellow)">${line}</span>\n`;
    }
  }

  // Bare-skin urine/feces residue — the fallback when a targeted body part had
  // no garment to soak (stainCreatureBodyPart in engine/bodily.js).
  const soilNote = soilDescription(target, isSelf, new Set(Object.keys(bySlot)));
  if (soilNote) msg += `<span style="color:var(--yellow)">${soilNote}</span>\n`;

  if (!bodyPieces.length && !weapon && !accessories.length) {
    const nakedLines = isSelf
      ? [
          `You have nothing on. Not a thread. You are, in the technical sense, naked.`,
          `You're wearing exactly nothing. It's a look. A bold one.`,
          `You're completely undressed. Whether that's a statement or an oversight isn't clear.`,
        ]
      : [
          `${handle} is wearing nothing. Absolutely nothing. You respect the commitment.`,
          `${handle} has nothing on. Not a stitch. You make a note of this and move on.`,
          `${handle} is completely undressed. They seem unbothered by it.`,
        ];
    msg += nakedLines[Math.floor(Math.random() * nakedLines.length)];

    // MIS-gated body details + arousal-on-examine — MIS plugin hook.
    const misNotes = await fireHook('player.appearanceMisNotes', { target, viewer, isSelf, broadcast, naked: true });
    if (misNotes) msg += misNotes;

    return msg.trim();
  }

  const sentences = [];
  let namedUsed = false;

  // First sentence uses "Name is ...", subsequent use "They are ..." / "You are ..."
  function subject(nameVerb, theyVerb, youVerb) {
    if (isSelf) return youVerb;
    if (!namedUsed) { namedUsed = true; return `${handle} ${nameVerb}`; }
    return theyVerb;
  }

  if (bodyPieces.length) {
    sentences.push(cap(`${subject('is wearing', "they're wearing", "you're wearing")} ${bodyPieces.join(', ')}.`));
  }

  if (weapon) {
    sentences.push(cap(`${subject('is carrying', "they're carrying", "you're carrying")} ${withArticle(weapon.name)}.`));
  }

  if (accessories.length) {
    const place = isSelf ? 'on you' : 'on them';
    const accList = accessories.map(a => withArticle(a.name)).join(', ');
    sentences.push(cap(`${subject('has', 'they have', 'you have')} ${accList} ${place}.`));
  }

  msg += sentences.join(' ');

  // MIS-gated details for clothed players + arousal-on-examine — MIS plugin hook.
  const clothedMisNotes = await fireHook('player.appearanceMisNotes', { target, viewer, isSelf, broadcast, naked: false, bySlot, layerCounts });
  if (clothedMisNotes) msg += clothedMisNotes;

  return msg.trim();
}

// Qualitative fullness line for a fillable container, from its instance fluid
// state and class capacity. Absent/0 amount reads as empty.
function describeFill(customData, capacity) {
  const amount = customData?.fluid_amount || 0;
  if (amount <= 0 || !capacity) return "It's empty.";
  const fluid = customData?.fluid_type || 'fluid';
  const pct = (amount / capacity) * 100;
  let level;
  if (pct >= 100) level = 'full';
  else if (pct > 75) level = 'mostly full';
  else if (pct < 25) level = 'mostly empty';
  else level = 'half full';
  return `It is ${level} of ${fluid}.`;
}

// The verbs an inventory item affords — the single source shared by `examine`
// and `help <item>`, so the two never disagree. `equip`/`unequip` for anything
// with a body `slot` (state-aware from is_equipped), then the item's own
// affordances from itemActions.js, the same list the inventory payload carries.
function itemActionVerbs(it) {
  const verbs = [];
  if (it.tags && Object.prototype.hasOwnProperty.call(it.tags, 'slot')) {
    verbs.push(it.is_equipped ? 'unequip' : 'equip');
  }
  for (const v of itemVerbs(it)) if (!verbs.includes(v)) verbs.push(v);
  return verbs;
}

async function cmdExamine(targetStr, player, broadcast) {
  if (!targetStr || targetStr === 'room') {
    const zone = getZone(player.current_zone);
    if (!zone) return { type:'error', message:"You're nowhere. This is a bug." };
    return { type:'look', message: await describeZone(zone, player), zone: zone.id, minimap: getMinimapData(player.current_zone, 8, player) };
  }

  const t = targetStr.toLowerCase();

  // Self-look
  if (t === 'me' || t === 'myself' || t === 'self') {
    return { type:'examine', message: await describePlayerAppearance(player, true, player, broadcast) };
  }

  const { rows } = await query(`SELECT pi.id AS inv_id, pi.custom_data, pi.is_equipped, pi.container_id, pi.created_at, i.* FROM player_inventory pi JOIN items i ON i.id=pi.item_id WHERE pi.player_id=$1 AND pi.container_id IS NULL AND i.name ILIKE $2 LIMIT 1`, [player.id, `%${targetStr}%`]);
  if (rows.length) {
    const it = rows[0];
    let msg = `<span class="zone-name">${it.name}</span>\n${it.tags?.description ?? it.description}`;
    if (it.tags && Object.prototype.hasOwnProperty.call(it.tags, 'container')) {
      const { describeContainer } = await import('./inventory.js');
      msg += `\n\n${await describeContainer({ id: it.inv_id, name: it.name, tags: it.tags })}`;
    }
    if (it.tags && Object.prototype.hasOwnProperty.call(it.tags, 'fillable')) {
      msg += `\n${describeFill(it.custom_data, it.tags.fillable)}`;
    }
    // A cooking vessel is more than a bag of things: what's in it is at some
    // stage, the pan itself may be carrying fond, and the whole lot is on its
    // way to being some particular dish. All derived, nothing written.
    if (it.tags && Object.prototype.hasOwnProperty.call(it.tags, 'vessel')) {
      const vessel = await fireHook('item.describeVessel', { ...it, id: it.inv_id }, player);
      if (vessel) msg += `\n${vessel}`;
    }
    if (it.tags && Object.prototype.hasOwnProperty.call(it.tags, 'perishable')) {
      const fresh = await fireHook('item.checkFreshness', { ...it, id: it.inv_id }, player);
      if (fresh) msg += `\n${freshnessLine(fresh.state)}`;
    }
    // How worn it is, and what's been done to it before. Derived, no query, and
    // deliberately SILENT for a pristine never-mended thing — the overwhelming
    // majority of items read exactly as they did before durability existed.
    const condLine = conditionLine({ ...it, id: it.inv_id });
    if (condLine) msg += `\n${condLine}`;
    if (it.custom_data?.cooking) {
      // Shown whether or not it reads as `done`: a profiled cook stays on the
      // heat after it's ready, and "perfect, but not for much longer" is the
      // entire telegraph telling you to go and plate it.
      const cooking = await fireHook('item.checkCooking', { ...it, id: it.inv_id }, player);
      if (cooking) msg += `\n<span class="text-dim">It's ${cooking.text}.</span>`;
    } else if (it.tags && Object.prototype.hasOwnProperty.call(it.tags, 'needs_cooking')) {
      msg += `\n<span class="text-dim">It's ${it.custom_data?.cooked ? 'cooked through' : 'raw, probably not safe to eat like this'}.</span>`;
    }
    // What's been done to it before the heat: scored, beaten out, sitting in a
    // marinade. A marinade is a timer the player is meant to read, so it has to
    // surface somewhere the same way resting does.
    if (!it.custom_data?.cooking && !it.custom_data?.cooked) {
      const prep = await fireHook('cooking.prepText', it.custom_data, player);
      if (prep) msg += `\n<span class="text-dim">It's ${prep}.</span>`;
    }
    // How well it was cooked, once plated — otherwise a Masterful steak looks
    // exactly like a Poor one sitting in your pack. Independent of needs_cooking:
    // food that's fine raw (a tomato) can still be cooked well or badly.
    if (it.custom_data?.cook_quality) {
      const q = it.custom_data.cook_quality;
      msg += `\n<span class="text-dim">Cooked ${q === 'masterful' ? 'to a masterful turn' : q}.</span>`;
      // A plated cut carries on changing after it leaves the pan. Resting is
      // worth a quarter of the meal, and this is the only way to know when it's
      // there — without it the timer exists but nobody can read it.
      const rest = await fireHook('cooking.restText', it.custom_data, player);
      if (rest) msg += `\n<span class="text-dim">It's ${rest}.</span>`;
    }
    const acts = itemActionVerbs(it);
    if (acts.length) {
      const links = acts.map(v =>
        `<span class="action-link" data-action="${v}" data-target="${escAttr(it.name)}">${v}</span>`
      ).join('  ');
      msg += `\n<span class="text-dim">Actions:</span> ${links}`;
    }
    return { type:'examine', message: msg };
  }
  // WHAT YOU SEE IS WHAT YOU TYPE. A psychedelic may have made a piece in here
  // into something else for this viewer only — and the room has been listing it
  // under the new name ever since, so that is the name the player has to reach
  // for. Resolved BEFORE the real-name query and, below, the real name is struck
  // out of that query's results: the bed is a sleeping lion, `examine lion`
  // works, and `examine bed` finds no bed, because there isn't one.
  const named = findTransformByName(player.id, targetStr);
  const furnPat = `%${targetStr}%`;
  const furnitureRowsRaw = named
    ? [getFurnitureById(named.furnitureId)].filter(Boolean)
    : getZoneFurniture(player.current_zone).filter(f => ilike(f.name, furnPat));
  const furnitureRows = named ? furnitureRowsRaw : furnitureRowsRaw.filter(f => !isTransformed(player.id, f.id));
  if (furnitureRows.length) {
    let f = furnitureRows[0];
    if (furnitureRows.length > 1) {
      // Multiple furniture match (e.g. several street cams under "cam") — let SIFT
      // disambiguate: prompt when they're distinct, auto-pick when interchangeable.
      const fr = siftResolve(t, furnitureRows);
      if (fr.type === 'ambiguous') {
        createSelectionState(player.id, fr.candidates, { verb: 'examine' });
        return { type:'output', message: formatSelectionPage({ allCandidates: fr.candidates, visibleIndex: 0, pageSize: 5 }) };
      }
      if (fr.type === 'match') f = fr.candidate;
    }
    // A psychedelic can have made this piece into something else, for this viewer
    // only. This row is the cache's own object, so never mutate it: copy.
    const tf = getTransform(player.id, f.id);
    if (tf) {
      const look = tf.looks?.length ? tf.looks[Math.floor(Math.random() * tf.looks.length)] : null;
      f = { ...f, name: tf.name || f.name, description: look || tf.description || f.description };
    }
    let msg = `<span class="zone-name">${f.name}</span>\n${f.description}`;
    // What you see only by looking closely: authored beside the piece, never in the room line.
    if (typeof f.flags?.examine_detail === 'string' && f.flags.examine_detail) msg += `\n${f.flags.examine_detail}`;
    const furnitureExtra = await fireHook('furniture.describe', f, player);
    if (furnitureExtra) msg += `\n${furnitureExtra}`;
    const interactions = f.flags?.interactions || [];
    // Structural action links a type-branch renders itself (state-dependent, like
    // a light's on/off switch), plus the verbs it therefore wants held back from
    // the generic list. Both are drained into ONE Actions line at the end of the
    // furniture block — no branch can forget to emit the piece's own affordances.
    const structural = [];
    const excludeVerbs = [];
    if (f.object_type === 'light') {
      if (f.light_type === 'streetlight') {
        msg += `\n<span class="light-state ${f.light_on ? 'light-on' : 'light-off'}">Currently ${f.light_on ? 'lit' : 'dark'}: city-grid controlled, no switch out here.</span>`;
      } else {
        msg += `\n<span class="light-state ${f.light_on ? 'light-on' : 'light-off'}">Currently ${f.light_on ? 'on' : 'off'}.</span>`;
        if (interactions.includes('switch')) {
          const n = f.name.toLowerCase();
          const stateDir = f.light_on ? 'off' : 'on';
          structural.push(`<span class="action-link" data-action="switch" data-target="${stateDir} ${escAttr(n)}">switch ${stateDir}</span>`);
          structural.push(`<span class="action-link" data-action="turn" data-target="${stateDir} ${escAttr(n)}">turn ${stateDir}</span>`);
          excludeVerbs.push('switch', 'flip', 'turn');
        }
      }
    } else if (f.object_type === 'container') {
      const n = f.name.toLowerCase();
      structural.push(`<span class="action-link" data-action="open" data-target="${escAttr(n)}">open</span>`);
      excludeVerbs.push('open');
    } else if (f.object_type === 'media_deck' || f.flags?.media_deck) {
      const flags = f.flags || {};
      const channelId = flags.channel_id;
      const deckActive = flags.deck_active;

      let channelLabel = null;
      let liveCount = 0;
      if (channelId) {
        const { rows: chRows } = await query(
          'SELECT name, number FROM media_channels WHERE id=$1', [channelId]
        );
        if (chRows.length) channelLabel = `Ch ${chRows[0].number}: ${chRows[0].name}`;
        const { rows: camRows } = await query(
          `SELECT COUNT(*)::int AS cnt FROM media_cameras
           WHERE streaming_channel_id=$1 AND is_streaming=1 AND is_powered=1`,
          [channelId]
        );
        liveCount = camRows[0]?.cnt || 0;
      }

      // A camera patched into a consumer deck's spare input counts as loaded: the
      // deck is feeding the set, just not off a tape. Same rule the panel uses
      // (_miniDeckPlayback in plugins/broadcast/index.js) — keep the two in step.
      const camPatch = flags.deck_cam_source?.deviceId ? flags.deck_cam_source : null;
      const isLoad = !!deckActive || !!camPatch;
      // A consumer tape player is not a studio deck and should not pretend to be
      // one. It has no cameras and no transmitter, so LIVE is meaningless on it —
      // the only question it can answer is whether the tape is running, and that
      // needs the SET as well as the tape: a machine loaded and ready is still
      // not playing if the television above it is showing a station.
      const isMini = !!flags.mini_deck;
      let miniPlaying = false, miniWhyNot = 'nothing loaded';
      if (isMini) {
        let deckNumber = null;
        if (channelId) {
          const { rows } = await query('SELECT number FROM media_channels WHERE id=$1', [channelId]);
          deckNumber = rows[0]?.number ?? null;
        }
        // The receiver this unit feeds — same room, the deck override is zone-scoped.
        const tuned = getZoneFurniture(f.zone_id)
          .map(x => Number(x.flags?.tuned_channel))
          .filter(n => Number.isFinite(n));
        const onInput = deckNumber != null && tuned.includes(deckNumber);
        miniPlaying = isLoad && onInput;
        if (!isLoad) miniWhyNot = 'nothing loaded';
        else if (!tuned.length) miniWhyNot = 'the set is off';
        else if (!onInput) miniWhyNot = `the set is on channel ${tuned[0]}`;
      }
      const isLive = !isMini && !isLoad && liveCount > 0;

      const liveDot  = isLive
        ? `<span style="color:var(--red);font-weight:bold;letter-spacing:1px">⬤ LIVE</span>`
        : `<span style="color:var(--border)">○ LIVE</span>`;
      const loadDot  = isLoad
        ? `<span style="color:var(--cyan);font-weight:bold;letter-spacing:1px">⬤ LOAD</span>`
        : `<span style="color:var(--border)">○ LOAD</span>`;

      let statusLine;
      if (isMini) {
        const { rows: bcRows } = (deckActive && !camPatch)
          ? await query('SELECT name FROM media_broadcasts WHERE id=$1', [deckActive])
          : { rows: [] };
        const bcName = camPatch ? `LIVE FEED — ${camPatch.label || 'camera'}` : (bcRows[0]?.name || deckActive);
        statusLine = miniPlaying
          ? `<span style="color:var(--cyan)">▶ PLAYING:</span> <span style="color:var(--text)">${bcName}</span>`
          : `<span style="color:var(--border)">■ NOT PLAYING</span> <span style="color:var(--text-dim)">— ${miniWhyNot}</span>`;
      } else if (isLive) {
        const camTag = `<span style="color:var(--text-dim)">${liveCount} cam${liveCount !== 1 ? 's' : ''} online</span>`;
        const chTag  = channelLabel ? `<span style="color:var(--text-dim)">${channelLabel}</span>` : '';
        statusLine = `<span style="color:var(--red)">▶ TRANSMITTING LIVE</span>  ${[chTag, camTag].filter(Boolean).join('  ·  ')}`;
      } else if (isLoad) {
        const { rows: bcRows } = await query(
          'SELECT name FROM media_broadcasts WHERE id=$1', [deckActive]
        );
        const bcName = bcRows[0]?.name || deckActive;
        const chTag  = channelLabel ? `<span style="color:var(--text-dim)">${channelLabel}</span>` : '';
        statusLine = `<span style="color:var(--cyan)">▶ CASSETTE:</span> <span style="color:var(--text)">${bcName}</span>${chTag ? `  ·  ${chTag}` : ''}`;
      } else {
        const chTag = channelLabel ? `<span style="color:var(--text-dim)">${channelLabel}</span>` : '';
        statusLine = `<span style="color:var(--border)">— STANDBY</span>${chTag ? `  ·  ${chTag}` : ''}`;
      }

      // List cassettes currently stored in the deck container.
      const { rows: cassetteRows } = await query(
        `SELECT i.tags FROM player_inventory pi JOIN items i ON i.id = pi.item_id WHERE pi.container_id=$1 ORDER BY i.name`,
        [f.id]
      );
      let cassetteList = '';
      if (cassetteRows.length) {
        const bcIds = cassetteRows.map(r => {
          const t = typeof r.tags === 'string' ? JSON.parse(r.tags) : (r.tags || {});
          return t.broadcast_id;
        }).filter(Boolean);
        let nameMap = {};
        if (bcIds.length) {
          const { rows: bcRows } = await query(
            `SELECT id, name FROM media_broadcasts WHERE id = ANY($1)`, [bcIds]
          );
          for (const b of bcRows) nameMap[b.id] = b.name;
        }
        const lines = bcIds.map(id => {
          const isActive = id === deckActive;
          const label = nameMap[id] || id;
          return isActive
            ? `  <span style="color:var(--cyan)">▶ ${label}</span>`
            : `  <span style="color:var(--text-dim)">◦ ${label}</span>`;
        });
        cassetteList = '\n' + lines.join('\n');
      } else {
        cassetteList = '\n  <span style="color:var(--border)">— empty —</span>';
      }

      structural.push(`<span class="action-link" data-action="use" data-target="${escAttr(f.name.toLowerCase())}">use</span>`);
      if (deckActive) structural.push(`<span class="action-link" data-action="eject" data-target="">eject</span>`);
      excludeVerbs.push('use', 'eject');
      // A consumer unit shows ONE lamp, and it is smaller: no LIVE (it transmits
      // nothing), tighter padding, and every colour comes from the player's own
      // theme variables so it sits in whatever palette they are running rather
      // than in the studio's.
      const lamps = isMini
        ? `<span style="color:${miniPlaying ? 'var(--cyan)' : 'var(--border)'};font-weight:bold;letter-spacing:1px">${miniPlaying ? '⬤' : '○'} PLAY</span>`
        : `${liveDot}${loadDot}`;
      const chrome = isMini
        ? 'display:inline-flex;gap:10px;padding:3px 8px;background:var(--bg2);border:1px solid var(--border);border-radius:2px;margin:3px 0;font-size:0.92em'
        : 'display:inline-flex;gap:18px;padding:6px 10px;background:var(--bg2);border:1px solid var(--border);border-radius:2px;margin:4px 0';
      // A branded consumer unit gets a faceplate rather than a rack lamp strip:
      // maker's badge on the left, a loading slot that reports the tape, and the
      // one transport lamp on the right. Brand is content (`flags.deck_brand`), so
      // an unbranded machine keeps the plain strip and nothing here is hardcoded.
      const brand = isMini && typeof flags.deck_brand === 'string' ? flags.deck_brand.trim() : '';
      if (brand) {
        const mark = escAttr(String(flags.deck_mark || '✦'));
        const badge = `<span style="color:var(--accent);font-weight:bold;letter-spacing:2px">${mark} ${escAttr(brand.toUpperCase())}</span>`;
        const rule = `<span style="color:var(--border)">│</span>`;
        // The door is the only part that moves: dark when empty, lit amber with the
        // cassette in it — the amber bar the description promises.
        const slot = isLoad
          ? `<span style="color:var(--yellow);letter-spacing:1px">▮▮▮▮▮▮</span>`
          : `<span style="color:var(--border);letter-spacing:1px">▭▭▭▭▭▭</span>`;
        const face = 'display:inline-flex;align-items:center;gap:10px;padding:4px 10px;background:var(--bg2);'
          + 'border:1px solid var(--border);border-top-color:var(--accent);border-radius:5px;'
          + 'margin:3px 0;font-size:0.92em';
        msg += `\n<span style="${face}">${badge}${rule}${slot}${rule}${lamps}</span>\n${statusLine}${cassetteList}`;
      } else {
        msg += `\n<span style="${chrome}">${lamps}</span>\n${statusLine}${cassetteList}`;
      }
    } else if (f.object_type === 'broadcast_camera') {
      const flags = f.flags || {};
      const camId = flags.camera_id;
      let camStatus = '';
      if (camId) {
        const { rows: camRows } = await query(
          'SELECT is_powered, is_streaming, is_recording, streaming_channel_id FROM media_cameras WHERE id=$1', [camId]
        );
        if (camRows.length) {
          const cam = camRows[0];
          const streaming = cam.is_streaming && cam.is_powered;
          const recording = cam.is_recording && cam.is_powered;
          const chId = cam.streaming_channel_id;
          let chLabel = '';
          if (chId) {
            const { rows: chRows } = await query('SELECT name, number FROM media_channels WHERE id=$1', [chId]);
            if (chRows.length) chLabel = `Ch ${chRows[0].number}: ${chRows[0].name}`;
          }
          const streamDot = streaming
            ? `<span style="color:var(--red);font-weight:bold">⬤ STREAMING</span>`
            : `<span style="color:var(--border)">○ STREAMING</span>`;
          const recDot = recording
            ? `<span style="color:var(--accent2);font-weight:bold">⬤ REC</span>`
            : `<span style="color:var(--border)">○ REC</span>`;
          camStatus = `\n<span style="display:inline-flex;gap:18px;padding:6px 10px;background:var(--bg2);border:1px solid var(--border);border-radius:2px;margin:4px 0">${streamDot}${recDot}</span>`;
          if (chLabel) camStatus += `\n<span style="color:var(--text-dim)">→ ${chLabel}</span>`;
          // Only claim record/stream when the camera row actually backs them; a
          // furniture piece with a dangling camera_id still gets its generic
          // affordances from the shared Actions line below.
          structural.push(`<span class="action-link" data-action="record" data-target="${escAttr(f.name.toLowerCase())}">record</span>`);
          structural.push(`<span class="action-link" data-action="stream" data-target="${escAttr(f.name.toLowerCase())}">stream</span>`);
          excludeVerbs.push('record', 'stream');
        }
      }
      msg += camStatus;
    } else if (f.object_type === 'generator' || f.object_type === 'junction_box') {
      // Pop the grungy industrial inspection overlay, and give text fallback + actions.
      const genId = f.flags?.generator_id || null;
      let g = null;
      if (genId) {
        const { rows: gr } = await query('SELECT status, capacity_kw, remaining_kw FROM generators WHERE id=$1', [genId]);
        g = gr[0] || null;
      }
      const destroyed = (f.hp ?? 1) <= 0;
      const online = !destroyed && g?.status === 'online';
      const integrityPct = Math.max(0, Math.round(((f.hp ?? 0) / (f.hp_max || 1)) * 100));
      sendToPlayer(player.id, {
        type: 'device_inspect_panel',
        deviceType: f.object_type, name: f.name,
        integrityPct, hp: f.hp, hpMax: f.hp_max,
        online, destroyed,
        capacityKw: g?.capacity_kw ?? null,
        outputKw: g?.remaining_kw ?? null,
        hackable: false,
      });
      const n = f.name.toLowerCase();
      const stateLbl = destroyed
        ? '<span style="color:var(--red)">WRECKED — offline</span>'
        : online ? '<span style="color:var(--green)">Online</span>'
                 : '<span style="color:var(--yellow)">No power</span>';
      structural.push(`<span class="action-link" data-action="attack" data-target="${escAttr(n)}">attack</span>`);
      if (destroyed) structural.push(`<span class="action-link" data-action="repair" data-target="${escAttr(n)}">repair</span>`);
      excludeVerbs.push('attack', 'repair');
      msg += `\n<span class="text-dim">Status:</span> ${stateLbl} · integrity ${integrityPct}%`;
    }
    // The single Actions render point for every piece of furniture, whatever its
    // object_type: what the branch drew structurally, then every affordance the
    // piece declares — flags.interactions (sit/lie/lean → "on <name>") plus the
    // gated specialized-action registry (read/drink/scrub → "<name>").
    const acts = [...structural, ...genericFurnitureLinks(f, excludeVerbs, player)];
    if (acts.length) msg += `\n<span class="text-dim">Actions:</span> ${acts.join('  ')}`;
    return { type:'examine', message: msg };
  }
  const matchAnyGenerator = /generator/i.test(targetStr);
  // The sleeping-player lookup further down rides in this same statement: a
  // door or an offline sleeper used to cost a second round trip after this one.
  const { rows: [genSleep] } = await query(
    `SELECT (SELECT row_to_json(g) FROM generators g
              WHERE zone_id=$1 AND ($2 OR name ILIKE $3) LIMIT 1) AS gen,
            (SELECT row_to_json(p) FROM players p
              WHERE LOWER(handle) LIKE $4 AND current_zone=$1 AND offline_sleeping=TRUE LIMIT 1) AS sleeper`,
    [player.current_zone, matchAnyGenerator, `%${targetStr}%`, `%${t}%`]
  );
  const generatorRows = genSleep?.gen ? [genSleep.gen] : [];
  if (generatorRows.length) {
    const gen = generatorRows[0];
    // current_load_kw is RAM-only derived state (the power sim stopped
    // persisting it), so this reads the live model rather than the DB column —
    // which would otherwise be frozen at whatever it last held.
    const { totalLoad, zoneCount } = getGeneratorLoad(gen.id);
    const statusLabel = gen.status === 'online' ? 'RUNNING' : gen.status.toUpperCase();
    const typeLabel = gen.generator_type === 'city_plant' ? 'city power plant' : gen.generator_type === 'building' ? 'building generator' : 'portable generator';
    let msg = `${gen.name || 'Generator'}\nA permanent ${typeLabel}. No fuel required; it just runs.\n\n` +
      `STATUS: ${statusLabel}\nOUTPUT: ${gen.capacity_kw}kW capacity, ${totalLoad}kW current draw\n` +
      `SERVING: ${zoneCount} zone${zoneCount === 1 ? '' : 's'}`;
    if (totalLoad > gen.capacity_kw) msg += `\n<span class="generator-overload">⚠ OVERLOADED: drawing more than rated capacity.</span>`;
    return { type:'examine', message: msg };
  }
  // Inside a dream or a hallucination, the room's own objects and its wandering
  // figure answer first. They aren't furniture, NPCs or items — they exist only on
  // the transient zone — so nothing further down would ever match them. (Authored
  // since the dreamscape shipped and unreachable until now: `dreamObjectsAt` had no
  // caller, so a dream's "things to poke at" could not in fact be poked at.)
  if (isDreamZone(player.current_zone)) {
    const t = targetStr.toLowerCase();
    const obj = dreamObjectsAt(player.current_zone).find(o => o.name.toLowerCase().includes(t));
    if (obj) {
      // Looking at the last unseen thing in the last unseen room finishes the
      // dream — it comes apart around you rather than ejecting you. See
      // beginDissolve; the wake itself is the caller's, not this module's.
      noteDreamProgress(player, markObjectSeen(player.current_zone, obj.name), broadcast);
      return { type: 'examine', message: `${titleCaseName(obj.name)}\n${obj.look}` };
    }
    const figure = presenceAt(player.current_zone);
    if (figure && figure.name.toLowerCase().includes(t)) {
      const look = figure.looks.length ? figure.looks[Math.floor(Math.random() * figure.looks.length)] : "You can't afterwards say what it was.";
      return { type: 'examine', message: `${titleCaseName(figure.name)}\n${look}` };
    }
  }

  // Zone entities: enemies, NPCs, live players — combined SIFT pool
  const enemies = getZoneEnemies(player.current_zone);
  // A psychedelic may have dressed somebody in the room as something else for
  // this viewer. The transformed name is what they can see, so it is what SIFT
  // must answer to — but `_realName` rides along, and the action links below are
  // built from it, so clicking `talk`/`attack` still reaches the actual person.
  const npcs = applyNpcTransforms(player.id, getZoneNpcs(player.current_zone));
  const others = getZonePlayers(player.current_zone).filter(p => p.id !== player.id);
  const zoneEntities = [
    ...enemies.map(e => ({ ...e, _examType: 'enemy' })),
    ...npcs.map(n => ({ ...n, _examType: 'npc' })),
    ...others.map(p => ({ ...p, name: p.handle, _examType: 'player' })),
  ];
  const er = siftResolve(t, zoneEntities);
  if (er.type === 'ambiguous') {
    createSelectionState(player.id, er.candidates, { verb: 'examine' });
    return { type:'output', message: formatSelectionPage({ allCandidates: er.candidates, visibleIndex: 0, pageSize: 5 }) };
  }
  if (er.type === 'match') {
    const c = er.candidate;
    if (c._examType === 'enemy') {
      const attackLink = `<span class="action-link" data-action="attack" data-target="${escAttr(c.name)}" title="Attack ${escAttr(c.name)}">attack</span>`;
      // What's visibly wrong with it. Without this a player aiming at a limb is
      // working blind — the wound would exist and change the fight, but nothing
      // would ever say so. Mirrors `player.appearanceNotes`; absent the injury
      // plugin, this is empty and the line is exactly what it always was.
      const notes = await fireHook('enemy.appearanceNotes', { target: c, viewer: player });
      const wounds = notes ? `\n<span class="text-dim">${notes}</span>` : '';
      return { type:'examine', message:`${c.name}\n${c.description}\nHP: ${c.hp}/${c.hp_max}${wounds}\n<span class="text-dim">Actions:</span> ${attackLink}` };
    }
    if (c._examType === 'npc') {
      // What they LOOK like to this viewer, which may not be a person at all.
      const seen = c._transformed;
      const linkName = c._realName || c.name;
      let postureLine = '';
      if (c._ai?.homeSleeping) {
        const where = c.sittingOn ? `the ${c.sittingOn}` : 'the floor';
        postureLine = `\n<span class="text-dim">${c.name} is asleep on ${where}.</span>`;
      } else if (c.posture === 'lying') {
        const where = c.sittingOn ? `the ${c.sittingOn}` : 'the floor';
        postureLine = `\n<span class="text-dim">${c.name} is lying on ${where}.</span>`;
      }
      const talkLink   = `<span class="action-link" data-action="talk" data-target="${escAttr(linkName)}" title="Talk to ${escAttr(c.name)}">talk</span>`;
      const attackLink = `<span class="action-link" data-action="attack" data-target="${escAttr(linkName)}" title="Attack ${escAttr(c.name)}">attack</span>`;
      // An animal gets `pet` in place of `talk`, by the same predicate `pet` uses.
      if (!seen && isAnimal(c)) {
        const petLink = `<span class="action-link" data-action="pet" data-target="${escAttr(linkName)}" title="Pet ${escAttr(c.name)}">pet</span>`;
        // what a plugin can tell by looking at it (plugins/pets: whether it's hungry or thirsty)
        const told = (await gatherHook('npc.describeAnimal', c, player)).filter((s) => typeof s === 'string' && s).map((s) => `\n<span class="text-dim">${s}</span>`).join('');
        return { type:'examine', message:`${c.name}\n${c.description}${postureLine}${told}\n<span class="text-dim">Actions:</span> ${petLink}  ${attackLink}` };
      }
      // A transformed person answers with the shape, not the biography — no
      // clothing line, no posture note about a body the viewer cannot see.
      if (seen) {
        const look = Array.isArray(seen.looks) && seen.looks.length
          ? seen.looks[Math.floor(Math.random() * seen.looks.length)]
          : seen.description;
        return { type:'examine', message:`${c.name}\n${look || seen.description}\n<span class="text-dim">Actions:</span> ${talkLink}  ${attackLink}` };
      }
      // their mood, as their face shows it (server/engine/npc-mood.js)
      const md = npcMoodOf(c), moodLine = md ? moodTell(md.m, md.i) : '';
      if (moodLine) postureLine += `\n<span class="text-dim">${c.name} ${moodLine}</span>`;
      return { type:'examine', message:`${c.name}\n${c.description}${postureLine}${npcClothingLine(c, player)}\n<span class="text-dim">Actions:</span> ${talkLink}  ${attackLink}` };
    }
    if (c._examType === 'player') {
      const app = await describePlayerAppearance(c, false, player, broadcast);
      const stealLink  = `<span class="action-link" data-action="steal" data-target="${escAttr(c.handle)}" title="Steal from ${escAttr(c.handle)}">steal</span>`;
      const attackLink = `<span class="action-link" data-action="attack" data-target="${escAttr(c.handle)}" title="Attack ${escAttr(c.handle)}">attack</span>`;
      // An ONLINE sleeper. The offline-sleeper branch further down already says
      // this and offers the loot, but a live sleeping body fell through to here
      // and read as an ordinary person standing about. Same shape as the NPC
      // branch above. `loot` opens their real inventory — cmdLootCorpse resolves
      // live players and gates on `.sleeping` — so the action has to be offered
      // or the only way to find it is to guess the verb.
      // Absent body — asleep, or awake but somewhere else entirely on a
      // dissociative. Either way they're standing here and can be gone through.
      const tell = bodyTell(c, player.current_zone);
      if (tell) {
        const where = c.sittingOn ? `the ${c.sittingOn}` : 'the floor';
        const line = tell === 'sleeping'
          ? `${c.handle} is asleep on ${where}.`
          : `${c.handle} is upright and not here. The eyes are open and pointed at nothing, and whatever they're seeing, it isn't this room.`;
        const lootLink = `<span class="action-link" data-action="loot" data-target="${escAttr(c.handle)}" title="Loot ${escAttr(c.handle)}">loot</span>`;
        return { type:'examine', message: app + `\n<span class="text-dim">(${line})</span>\n<span class="text-dim">Actions:</span> ${lootLink}  ${stealLink}  ${attackLink}` };
      }
      return { type:'examine', message: app + `\n<span class="text-dim">Actions:</span> ${stealLink}  ${attackLink}` };
    }
  }
  // No live entity matched — check sleeping/offline players
  const sleepers = genSleep?.sleeper ? [genSleep.sleeper] : [];
  if (sleepers.length) {
    const s = sleepers[0];
    const app = await describePlayerAppearance(s, false, player, broadcast);
    const lootLink   = `<span class="action-link" data-action="loot"  data-target="${escAttr(s.handle)}" title="Loot ${escAttr(s.handle)}">loot</span>`;
    const attackLink = `<span class="action-link" data-action="attack" data-target="${escAttr(s.handle)}" title="Attack ${escAttr(s.handle)}">attack</span>`;
    const pinchLink  = `<span class="action-link" data-action="pinch" data-target="${escAttr(s.handle)}" title="Pinch ${escAttr(s.handle)} awake">pinch</span>`;
    return { type:'examine', message: app + `\n<span class="text-dim">(${s.handle} is asleep.)</span>\n<span class="text-dim">Actions:</span> ${lootLink}  ${attackLink}  ${pinchLink}` };
  }

  // Door examination: "examine door", "examine north", "examine door north", "examine north door"
  const EXAM_DIRS = ['north','south','east','west','up','down','in','out'];
  const EXAM_OPP  = { north:'south', south:'north', east:'west', west:'east', up:'down', down:'up', in:'out', out:'in' };

  // ── WHAT ELSE IS ON THIS DOOR ───────────────────────────────────────────
  // A gather, not a fire: a door can carry more than one thing worth reading —
  // a shop's trading hours, a notice, a warning — and there is no sense in which
  // one of them overwrites the others. The engine keeps the door and its lock;
  // what a shopfront says about its hours is the commerce plugin's knowledge and
  // is contributed from there (plugins/commerce), so nothing here has to learn
  // what a vendor is.
  //
  // Contributions land ABOVE the action links, because a notice is something you
  // read before deciding what to do about the door.
  async function describeDoor(examDoor, dirHint) {
    const lockTag  = getLockTagPublic(examDoor);
    const hpLine   = examDoor.hp <= 0 ? 'destroyed' : `${examDoor.hp}/${examDoor.hp_max} HP`;
    const stateStr = examDoor.hp > 0 ? (examDoor.is_open ? 'open' : 'closed') : '';
    const lockStr  = lockTag
      ? ` · ${lockNoun(lockTag) === 'lock' ? lockTag.type.replace('lock:', '') : lockNoun(lockTag)} [${examDoor.lock_state ?? 'no state'}]`
      : ' · no lock';
    let msg = `${examDoor.name || 'Door'} (${examDoor.door_type})\n${hpLine}${stateStr ? `, ${stateStr}` : ''}${lockStr}`;
    for (const line of await gatherHook('door.describe', examDoor, player)) msg += `
${line}`;
    const acts = examDoor.hp > 0 ? ['open', 'close'] : [];
    if (lockTag && examDoor.hp > 0) acts.push('lock', 'unlock');
    if (lockCanHack(lockTag) && examDoor.hp > 0 && examDoor.lock_state === 'locked') acts.push('hack');
    if (!lockTag && examDoor.hp > 0) acts.push('install');
    if (lockTag && examDoor.hp > 0) acts.push('uninstall');
    if (acts.length && dirHint) {
      const links = acts.map(v => `<span class="action-link" data-action="${v}" data-target="door ${dirHint}">${v}</span>`).join('  ');
      msg += `\n<span class="text-dim">Actions:</span> ${links}`;
    }
    return { type: 'examine', message: msg };
  }

  const examDir = EXAM_DIRS.find(d => t === d || t === `door ${d}` || t === `${d} door`);
  if (examDir) {
    const zone = getZone(player.current_zone);
    let examDoor = null;
    for (const targetId of exitTargets(zone, examDir)) {
      examDoor = doorOnLink(player.current_zone, examDir, targetId);
      if (examDoor) break;
    }
    examDoor = examDoor || getDoorForExit(player.current_zone, examDir);
    if (examDoor) return describeDoor(examDoor, examDir);
  }

  if (t === 'door') {
    const zone = getZone(player.current_zone);
    const local = getZoneDoors(player.current_zone);
    const farSide = [];
    for (const { dir, target: targetId } of allExits(zone)) {
      const d = doorOnLink(zone?.id, dir, targetId);
      if (d && !local.find(x => x.id === d.id)) farSide.push({ door: d, dir });
    }
    const localWithDir = local.map(d => ({ door: d, dir: d.exit_dir }));
    const all = [...localWithDir, ...farSide];
    if (all.length === 1) return describeDoor(all[0].door, all[0].dir);
    if (all.length > 1) {
      const dirs = all.map(e => e.dir).join(', ');
      return { type: 'error', message: `Multiple doors here. Specify a direction (${dirs}).` };
    }
  }

  // a piece by one of its other names (`flags.aliases`), last, so nothing that's really called this is passed over
  const other = getZoneFurniture(player.current_zone).find(f => Array.isArray(f.flags?.aliases) && !isTransformed(player.id, f.id) && f.name.toLowerCase() !== t && f.flags.aliases.some(a => String(a).toLowerCase() === t));
  if (other) return cmdExamine(other.name, player, broadcast);

  return { type:'error', message:`You don't see "${targetStr}" here.` };
}

async function cmdSpawn(args, player, broadcast) {
  if (!['admin', 'dev'].includes(player.role)) return { type: 'error', message: 'Access denied.' };
  const [itemId, zoneArg] = args;
  if (!itemId) return { type: 'error', message: 'Usage: spawn <item_id> [zone_id|here]' };
  const zoneId = (!zoneArg || zoneArg === 'here') ? player.current_zone : zoneArg;
  const { rows } = await query('SELECT id, name FROM items WHERE id=$1', [itemId]);
  if (!rows.length) return { type: 'error', message: `No item "${itemId}".` };
  const itemName = rows[0].name || itemId;
  const invId = `inv_spawn_${Date.now()}`;
  await query('INSERT INTO player_inventory (id,player_id,item_id,quantity) VALUES ($1,$2,$3,1)',
    [invId, `_ground_${zoneId}`, itemId]);
  broadcast?.(zoneId, { type: 'zone_event', message: `A ${itemName} appears.`, refresh: true });
  const zoneName = getZone(zoneId)?.name;
  const where = zoneName ? `${zoneName} (${zoneId})` : zoneId;
  logActivity('admin_cmd', player.handle, null, `spawn ${itemId} → ${where}`);
  return { type: 'output', message: `Spawned ${itemName} in ${where}.` };
}

async function cmdSpawnEnemy(args, player, broadcast) {
  if (!['admin', 'dev'].includes(player.role)) return { type: 'error', message: 'Access denied.' };
  const [enemyId, zoneArg] = args;
  if (!enemyId) return { type: 'error', message: 'Usage: spawnenemy <enemy_id> [zone_id|here]' };
  const zoneId = (!zoneArg || zoneArg === 'here') ? player.current_zone : zoneArg;
  if (!world.zones.get(zoneId)) return { type: 'error', message: `Zone "${zoneId}" isn't loaded.` };
  const { rows } = await query('SELECT * FROM enemies WHERE id=$1', [enemyId]);
  if (!rows.length) return { type: 'error', message: `No enemy template "${enemyId}".` };
  const instance = spawnEnemySync(rows[0], zoneId);
  broadcast?.(zoneId, { type: 'zone_event', message: `A ${instance.name} appears.`, refresh: true });
  const zoneName = world.zones.get(zoneId)?.name;
  const where = zoneName ? `${zoneName} (${zoneId})` : zoneId;
  logActivity('admin_cmd', player.handle, null, `spawnenemy ${enemyId} → ${where}`);
  return { type: 'output', message: `Spawned ${instance.name} (${instance.instanceId}) in ${where}.` };
}

// Admin force-set of a player's home (the zone their `home` verb walks back to).
// Bypasses the ownership gate the player-facing `home` bind enforces, and works
// on an online or offline target. Sets home_zone only — anchor_zone (respawn) is
// a separate seam. `here` (or omitted) = the admin's current zone.
async function cmdAdminSetHome(args, player) {
  if (player.role !== 'admin') return { type:'error', message:"You don't have the clearance for that." };
  const [handle, zoneArg] = args;
  if (!handle) return { type:'error', message:'Usage: sethome <player> [zone_id|here]' };
  const zoneId = (!zoneArg || zoneArg === 'here') ? player.current_zone : zoneArg;
  if (!getZone(zoneId)) return { type:'error', message:`No zone "${zoneId}".` };
  const { rows } = await query('SELECT id, handle FROM players WHERE LOWER(handle)=$1 LIMIT 1', [handle.toLowerCase()]);
  if (!rows.length) return { type:'error', message:`No player "${handle}".` };
  const target = rows[0];
  await query('UPDATE players SET home_zone=$1 WHERE id=$2', [zoneId, target.id]);
  const live = world.players.get(target.id);
  if (live) live.home_zone = zoneId;
  const zoneName = getZone(zoneId)?.name;
  const where = zoneName ? `${zoneName} (${zoneId})` : zoneId;
  logActivity('admin_cmd', player.handle, null, `sethome ${target.handle} → ${where}`);
  return { type:'output', message:`Set ${target.handle}'s home to ${where}.` };
}

// Reincarnate: wipe a player back to a brand-new account and drop them into the
// same prologue every fresh registration starts in (zone_the_inbetween — see
// server/api/routes.js apiRegister, which this mirrors). Owned property (aircraft/
// hangars/apartments) is released back to unowned stock rather than deleted
// outright; every other per-player table — inventory, skills, faction rep, quests,
// flags, jail, org membership, insurance, cargo drops, the death log, mutations,
// drug state, smuggle orders, active job contracts — is wiped outright. This is a
// true blank slate, not a soft reset, so it deliberately clears history too.
// An online target is KICKED rather than hot-patched: reconstructing a live
// session in place risks missing some in-memory field (cached armor, posture,
// equipped-item lists, …), where a fresh reconnect goes through the exact same
// login path every other player does and can't drift from it.
const REINCARNATE_WIPE_TABLES = [
  'player_inventory', 'player_skills', 'player_ideology_rep', 'player_mutations',
  'player_drug_state', 'player_flags', 'player_quests', 'player_deaths',
  'player_corpses', 'org_members', 'smuggle_orders', 'flight_contracts', 'jail_prisoners',
];
const REINCARNATE_WIPE_OWNER_TABLES = ['insurance_policies', 'insurance_claims', 'cargo_drops'];

// The wipe itself, factored out so the dev panel's Server Wipe can reuse it
// (server/api/routes.js). Takes an already-resolved { id, handle } row.
export async function reincarnatePlayer(target) {
  // Release owned property back to unowned stock.
  await query('UPDATE aircraft SET owner_id=NULL, hangar_id=NULL WHERE owner_id=$1', [target.id]);
  await query('DELETE FROM hangars WHERE owner_id=$1', [target.id]);
  await query('UPDATE apartments SET owner_id=NULL, owner_handle=NULL, is_locked=0, purchased_at=NULL, date_rented=NULL WHERE owner_id=$1', [target.id]);

  // Wipe every other per-player table — progress AND history.
  for (const t of REINCARNATE_WIPE_TABLES) await query(`DELETE FROM ${t} WHERE player_id=$1`, [target.id]).catch(() => {});
  // That sweep DELETEs player_flags wholesale — the one shape the flag funnel
  // deliberately has no API for — so any cached Map for this player is now a lie.
  // Unconditional: a no-op for an offline target, and the online one is kicked
  // below and re-hydrates from the (now empty) table on reconnect.
  evictPlayerFlags(target.id);
  // Plugins that mirror a wiped table in RAM (jail's roster) drop the player too.
  emit('player.wiped', { playerIds: [target.id] });
  for (const t of REINCARNATE_WIPE_OWNER_TABLES) await query(`DELETE FROM ${t} WHERE owner_id=$1`, [target.id]).catch(() => {});

  // Reset the players row itself to exactly what a fresh registration produces
  // (mirrors apiRegister's INSERT — including its literal sexuality default,
  // which is 'Female' regardless of biological_sex; not fixing that quirk here,
  // just faithfully reproducing "as if newly registered").
  const biologicalSex = Math.random() < 0.5 ? 'male' : 'female';
  const app = randomAppearance(biologicalSex);
  const startHp = maxHpForEndurance(0);
  await query(
    `UPDATE players SET
       bonus_xp=0, hp=$1, hp_max=$1, sanity=100, sanity_max=100, hunger=100, thirst=100, radiation=0,
       current_zone='zone_the_inbetween', anchor_zone='zone_start', home_zone=NULL,
       credits=20, bank_credits=0,
       stat_brawn=0, stat_reflexes=0, stat_endurance=0, stat_brains=0, stat_cool=0, stat_senses=0,
       gifted_stat_points=0, stamina=100, stamina_max=100, body_temp_c=37.0,
       visibly_mutated=0, covered_in_blood=0, origin_fragment=NULL, archetype=NULL,
       biological_sex=$2, hair_style=$3, hair_length=$4, hair_color=$5, eye_color=$6,
       height_cm=$7, weight_kg=$8, appearance_data=$9::jsonb, appearance_free_used=0,
       mis_enabled=0, horniness=0, erect=0, digestive_load=0, hydration_load=0,
       clothing_contamination='{}'::jsonb, sexuality='Female',
       mob_kills=0, player_kills=0, deaths=0, offline_sleeping=FALSE, died_offline=FALSE,
       last_seen=EXTRACT(EPOCH FROM NOW())
     WHERE id=$10`,
    [startHp, biologicalSex, app.hair_style, app.hair_length, app.hair_color, app.eye_color,
     app.height_cm, app.weight_kg, JSON.stringify(app.appearance_data), target.id]
  );

  // Kick an online target so their next login rebuilds the live session clean.
  const live = world.players.get(target.id);
  if (live) {
    sendToPlayer(target.id, { type: 'kicked', message: 'The Architect calls everything that was you back for revision. Log in again to begin.' });
    removePlayerFromZone(target.id, live.current_zone);
    removeLivePlayer(target.id);
  }

  return { wasOnline: !!live };
}

async function cmdReincarnate(args, player) {
  if (player.role !== 'admin') return { type:'error', message:"You don't have the clearance for that." };
  const [handle] = args;
  if (!handle) return { type:'error', message:'Usage: reincarnate <player>' };
  const { rows } = await query('SELECT id, handle FROM players WHERE LOWER(handle)=$1 LIMIT 1', [handle.toLowerCase()]);
  if (!rows.length) return { type:'error', message:`No player "${handle}".` };
  const target = rows[0];

  const { wasOnline } = await reincarnatePlayer(target);

  logActivity('admin_cmd', player.handle, null, `reincarnate ${target.handle}`);
  return { type:'output', message:`${target.handle} has been reincarnated — wiped to a fresh account, waiting in The Inbetween.${wasOnline ? ' (was online — kicked to reconnect clean)' : ''}` };
}

// Admin eviction. Turns a PLAYER out of every personal rental they hold, or an NPC
// out of their home unit — freeing the unit(s) for the next tenant. An evicted NPC
// immediately seeks the nearest vacant apartment (walking distance, so usually one in
// the same building) and moves in, re-registering it as home; if the whole map is full
// they're turned out to the residential lobby. Target is named globally (like sethome),
// player first (resolved by handle), then NPC (by name, exact before unique partial).
async function cmdEvict(args, player) {
  if (player.role !== 'admin') return { type:'error', message:"You don't have the clearance for that." };
  const name = args.join(' ').trim();
  if (!name) return { type:'error', message:'Usage: evict <player or npc>' };

  // A player's rental agreement lives in the `apartments` ledger keyed by owner_id.
  const { rows: pRows } = await query('SELECT id, handle, home_zone FROM players WHERE LOWER(handle)=$1 LIMIT 1', [name.toLowerCase()]);
  if (pRows.length) {
    const target = pRows[0];
    const { rows: owned } = await query(
      "SELECT zone_id FROM apartments WHERE owner_id=$1 AND COALESCE(owner_type,'player')='player'", [target.id]);
    if (!owned.length) return { type:'error', message:`${target.handle} isn't renting anywhere.` };
    const freed = [];
    for (const { zone_id } of owned) {
      const apt = getApartment(zone_id);
      if (apt) await releaseApartment(apt, zone_id);
      freed.push(getZone(zone_id)?.name || zone_id);
      // Drop their home bind if it pointed at a unit they just lost, so `home` can't
      // route them back to a place that's no longer theirs.
      if (target.home_zone === zone_id) {
        await query('UPDATE players SET home_zone=NULL WHERE id=$1', [target.id]);
        const live = world.players.get(target.id);
        if (live) live.home_zone = null;
      }
    }
    logActivity('admin_cmd', player.handle, null, `evict ${target.handle} (${freed.length} unit${freed.length===1?'':'s'})`);
    return { type:'output', message:`Evicted ${target.handle} from ${freed.join(', ')}. ${freed.length>1?'Those units are':'That unit is'} available again.` };
  }

  // Otherwise an NPC, matched by name — exact match first, then a single partial.
  const npcs = [...world.npcs.values()];
  const lname = name.toLowerCase();
  let matches = npcs.filter(n => (n.name || '').toLowerCase() === lname);
  if (!matches.length) matches = npcs.filter(n => (n.name || '').toLowerCase().includes(lname));
  if (!matches.length) return { type:'error', message:`No player or NPC called "${name}".` };
  if (matches.length > 1)
    return { type:'error', message:`"${name}" matches ${matches.length} NPCs — be more specific: ${matches.slice(0, 6).map(n => n.name).join(', ')}${matches.length > 6 ? '…' : ''}.` };
  const npc = matches[0];
  // A pet belongs to whoever has the flat it lives in, player or NPC, so it isn't a tenant to evict.
  if (npc.flags?.pet) return { type:'error', message:`${npc.name} is a pet. ${npc.name} lives with whoever has the flat; move ${npc.name} in the dev panel instead.` };

  const oldZoneId = npc.home_zone;
  if (!oldZoneId || !isApartmentZone(getZone(oldZoneId)))
    return { type:'error', message:`${npc.name} doesn't have an apartment to be evicted from.` };
  const oldName = getZone(oldZoneId)?.name || oldZoneId;

  const newZoneId = await findNearestVacantApartment(oldZoneId, oldZoneId);
  if (!newZoneId) {
    await clearNpcResidence(npc);
    logActivity('admin_cmd', player.handle, null, `evict ${npc.name} → no vacancy`);
    return { type:'output', message:`Evicted ${npc.name} from ${oldName}. No vacant unit anywhere — turned out to the residential lobby. ${oldName} is available again.` };
  }
  await rehomeNpc(npc, newZoneId);
  const newName = getZone(newZoneId)?.name || newZoneId;
  const building = getBuildingName(getZone(newZoneId));
  logActivity('admin_cmd', player.handle, null, `evict ${npc.name}: ${oldZoneId} → ${newZoneId}`);
  return { type:'output', message:`Evicted ${npc.name} from ${oldName} — it's available again. ${npc.name} moved into the nearest vacancy, ${newName}${building ? ` (${building})` : ''}, and now lives there.` };
}

async function applyLightSwitch(nameStr, dir, player, broadcast) {
  if (!nameStr) return { type:'error', message:'Specify a light name.' };
  const lightPat = `%${nameStr}%`;
  const light = getZoneFurniture(player.current_zone).find(f => f.object_type === 'light' && ilike(f.name, lightPat));
  if (!light) return { type:'error', message:`You don't see a light called "${nameStr}" here.` };
  if (light.light_type === 'streetlight') {
    return { type:'error', message:`${light.name} is city-grid infrastructure. It comes on by itself once it gets dark. There's no switch out here.` };
  }
  const newState = dir ? (dir === 'on' ? 1 : 0) : (light.light_on ? 0 : 1);
  if (light.light_on === newState) {
    return { type:'message', message:`${light.name} is already ${newState ? 'on' : 'off'}.` };
  }
  const powerStatus = getZonePowerStatus(player.current_zone);
  if (powerStatus === 'unpowered' && newState === 1) {
    return { type:'error', message:`The switch clicks, but nothing happens. No power reaches this room.` };
  }
  await updateFurniture(light.id, { light_on: newState });
  syncZoneLighting(player.current_zone);
  recalcZoneLoad(player.current_zone);
  await recomputePower().catch(()=>{});
  const flipMsg = newState
    ? `The ${light.name} flickers on.`
    : `The ${light.name} goes dark.`;
  const otherMsg = newState
    ? `${light.name} flickers on.`
    : `${light.name} goes dark.`;
  if (broadcast) broadcast(player.current_zone, { type: 'zone_event', message: otherMsg, refresh: true }, player.id);
  const zone = getZone(player.current_zone);
  const lookMsg = await describeZone(zone, player);
  return { type:'look', message: lookMsg, notify: flipMsg, zone: player.current_zone, minimap: getMinimapData(player.current_zone, 8, player) };
}

// "switch on/off <name>" or "switch <name> on/off" or "switch <name>" (toggle)
async function cmdSwitch(targetStr, player, broadcast) {
  if (!targetStr) return { type:'error', message:'Usage: switch on/off <light name>' };
  const words = targetStr.split(' ');
  const first = words[0].toLowerCase();
  const last  = words[words.length - 1].toLowerCase();
  let dir = null;
  let nameStr;
  if (first === 'on' || first === 'off') {
    dir = first;
    nameStr = words.slice(1).join(' ');
  } else if (last === 'on' || last === 'off') {
    dir = last;
    nameStr = words.slice(0, -1).join(' ');
  } else {
    nameStr = targetStr; // no direction — toggle
  }
  return applyLightSwitch(nameStr, dir, player, broadcast);
}

// "turn on/off <name>" or "turn <name> on/off"
async function cmdTurn(args, player, broadcast) {
  const first = args[0]?.toLowerCase();
  const last  = args[args.length - 1]?.toLowerCase();
  let dir, nameStr;
  if (first === 'on' || first === 'off') {
    dir = first;
    nameStr = args.slice(1).join(' ');
  } else if (last === 'on' || last === 'off') {
    dir = last;
    nameStr = args.slice(0, -1).join(' ');
  } else {
    return { type:'error', message:'Usage: turn on/off <light name>, or turn <light name> on/off' };
  }
  return applyLightSwitch(nameStr, dir, player, broadcast);
}

function cmdCorpses(player) {
  if (player.role !== 'admin') return { type:'error', message:"You don't have the clearance for that." };
  const list = [...world.corpses.values()];
  if (!list.length) return { type:'system', message:'No corpses on the map.' };
  const lines = list.map(c => `  ${c.name.padEnd(30)} zone: ${c.zoneId}`).join('\n');
  return { type:'system', message:`<span class="help-header">CORPSES (${list.length})</span>\n${lines}` };
}

async function cmdTeleport(targetZoneId, player, broadcast) {
  if (player.role !== 'admin') return { type:'error', message:"You don't have the clearance for that." };
  if (!targetZoneId) return { type:'error', message:'Teleport where? Usage: teleport <zone id>' };
  targetZoneId = resolveLanding(targetZoneId); // facades forward into their interior
  const targetZone = getZone(targetZoneId);
  if (!targetZone) return { type:'error', message:`No zone with id "${targetZoneId}" exists.` };

  const oldZoneId = player.current_zone;
  removePlayerFromZone(player.id, oldZoneId);
  addPlayerToZone(player.id, targetZoneId);
  player.current_zone = targetZoneId;
  await query('UPDATE players SET current_zone=$1 WHERE id=$2', [targetZoneId, player.id]);

  broadcast(oldZoneId, { type:'zone_event', message:`${player.handle} vanishes in a flicker of static.` }, player.id);
  broadcast(targetZoneId, { type:'zone_event', message:`${player.handle} flickers into existence out of nowhere.` }, player.id);

  // The arrival every server-made move announces (graph.js teleports, lifts, flight): the street view on foot
  // and ROOM follow you on it, so without it the 3D view stayed on the tile you left.
  emit('zone.entered', { actor: player, zone: targetZoneId, from: oldZoneId });

  logActivity('admin_cmd', player.handle, null, `teleport → ${targetZoneId}`);
  // `teleport` tells the client's 3D views to play the jump out and in, not a walked step.
  return { type:'move', teleport: true, message: await describeZone(targetZone, player), zone: targetZoneId, minimap: getMinimapData(targetZoneId, 8, player) };
}

// The `.admin` command reference. One hand-maintained catalog is the single
// source of truth — admin verbs are role-gated inline in their own handlers
// (scattered across the engine + plugins), so there's nothing to auto-derive
// from. When you add a new admin/dev verb, add a line here. `roles` lists who
// may run it; the panel only shows a viewer the verbs they can actually use.
// `args` empty ⇒ the client runs it on click; otherwise it prefills the input.
const ADMIN_COMMANDS = [
  { verb:'tp',              args:'<zone id>',              desc:'Teleport yourself to a zone.',                       roles:['admin'],                              cat:'World' },
  { verb:'corpses',         args:'',                       desc:'List every corpse currently on the map.',            roles:['admin'],                              cat:'World' },
  { verb:'purge',           args:'',                       desc:'Wipe your wanted stars + heat and combust every cop in the room.', roles:['admin'],                 cat:'World' },
  { verb:'sethome',         args:'<player> [zone|here]',   desc:"Force-set a player's home zone (default: your current zone).",     roles:['admin'],                 cat:'World' },
  { verb:'evict',           args:'<player or npc>',        desc:'End a tenant\'s lease and free the unit. Evicted NPCs move into the nearest vacant apartment.', roles:['admin'],       cat:'World' },
  { verb:'skipintro',       args:'',                       desc:'Local servers only: skip the intro and stand in the Clone Facility with the starter kit and tablet.', roles:['admin','dev'], cat:'World' },
  { verb:'reincarnate',     args:'<player>',               desc:'Wipe a player to a brand-new account, dropped into The Inbetween. Irreversible.', roles:['admin'],       cat:'World' },
  { verb:'lettherebelight', args:'',                       desc:'Add a lit, powered overhead fixture to this room.',  roles:['admin','dev'],                        cat:'World' },
  { verb:'spawn',           args:'<item id> [zone|here]',  desc:'Spawn an item (default: your current zone).',        roles:['admin','dev'],                        cat:'Spawning' },
  { verb:'spawnenemy',      args:'<enemy id> [zone|here]', desc:'Spawn an enemy (default: your current zone).',       roles:['admin','dev'],                        cat:'Spawning' },
  { verb:'kamehameha',      args:'[target]',               desc:'Insta-kill a named enemy, NPC, or player — or every enemy in the room if none named.', roles:['admin'],  cat:'Combat' },
  { verb:'makeitrain',      args:'',                       desc:'The Architect rains ₵100,000 onto your own balance.',  roles:['admin','dev','builder','designer','player'],                        cat:'World' },
  { verb:'soil',            args:'<player or npc>',        desc:'Make a target soil themselves. Rolled severity; NPCs react. No lasting stain on an NPC.', roles:['admin','dev'],       cat:'World' },
  { verb:'heal',            args:'',                       desc:'Restore your HP, stamina, sanity, hunger and thirst to full.', roles:['admin','dev'],                cat:'World' },
  { verb:'dresscyd',        args:'[save]',                 desc:'Dress the Cyd NPC from the saved outfit (save = snapshot current).', roles:['admin','dev'],           cat:'Content' },
  { verb:'cooktest',        args:'[difficulty] [hard]',    desc:'Open the cook minigame in test mode (no inventory).', roles:['admin','dev','builder','designer'],   cat:'Content' },
  { verb:'splicetest',      args:'',                       desc:'Open the splice designer in test mode.',             roles:['admin','dev','builder','designer'],   cat:'Content' },
  { verb:'invite',          args:'<player>',               desc:'Add a player to The Echelon invite list.',           roles:['admin'],                              cat:'Echelon' },
  { verb:'uninvite',        args:'<player>',               desc:'Remove a player from The Echelon invite list.',      roles:['admin'],                              cat:'Echelon' },
  { verb:'invites',         args:'',                       desc:'List The Echelon invite list.',                      roles:['admin'],                              cat:'Echelon' },
  { verb:'sail',            args:'<n|s|e|w>',              desc:"Steer The Echelon one water tile (from her bridge; 5-min cooldown). No arg shows helm status.", roles:['admin'], cat:'Echelon' },
  { verb:'dock',            args:'',                       desc:'Lower or retract The Echelon gangway to an adjacent pier.', roles:['admin'],                        cat:'Echelon' },
  { verb:'airemergency',    args:'[broadcast id]',         desc:"Seize every tuned TV in Architect with the Echelon's emergency bulletin (from the Emergency Broadcast Console).", roles:['admin','dev'], cat:'Echelon' },
  { verb:'endemergency',    args:'',                       desc:'End the emergency broadcast; normal programming resumes citywide.', roles:['admin','dev'],                cat:'Echelon' },
];

function cmdAdmin(player) {
  if (player.role !== 'admin') {
    return { type:'error', message:'Unknown command: "admin". Type HELP for commands.' };
  }
  const commands = ADMIN_COMMANDS
    .filter(c => c.roles.includes(player.role))
    .map(({ verb, args, desc, cat }) => ({ verb, args, desc, cat }));
  return { type:'admin_panel', role: player.role, commands };
}

// The command reference, as data — the single source shared by both `/help`
// (below) and the Tablet Help app (plugins/tablet/help-app.js). `text` holds raw
// angle brackets; cmdHelp escapes them for its HTML transcript, the tablet esc()s
// them itself. Add or reword a line here and both surfaces update together.
export const HELP_GROUPS = [
  { cat: 'MOVEMENT',   text: 'north south east west up down (n/s/e/w/u/d)  |  go <dir>  |  run  walk  sprint  |  gps <place>' },
  { cat: 'COMBAT',     text: 'attack <target>  |  loot <corpse>  |  butcher <corpse>' },
  { cat: 'ITEMS',      text: 'inventory  take <item>  drop  use  equip' },
  { cat: 'TABLET',     text: 'tablet (or os): map, bank, gear, chat, TV guide and the full help book on your wrist' },
  { cat: 'WORK',       text: 'quests  |  gigs (day work off a job board)  |  work / shift (steady jobs)' },
  { cat: 'FORAGING',   text: 'scavenge (junk, anywhere)  |  fish (rod required, at water)  |  mine (pick required, at a deposit)' },
  { cat: 'CONTAINERS', text: 'look in <container>  |  stow <item> in <container>  |  pull <item> from <container>' },
  { cat: 'CRAFTING',   text: 'recipes  |  craft <recipe_id>' },
  { cat: 'COOKING',    text: 'cook <food|vessel>  |  flip / stir  |  stove <low|mid|high>  |  doneness <food> <target>  |  plate' },
  { cat: 'TRADING',    text: 'shop <npc>  |  buy <item>  |  sell <item>' },
  { cat: 'HAULING',    text: 'drive (at a freight yard)  |  haul (contract loads)  |  market (buy low, sell far)  |  fuel  |  park' },
  { cat: 'ECONOMY',    text: 'balance  |  deposit <amt/all>  |  withdraw <amt/all>  (ATM required)  |  steal <player>' },
  { cat: 'PROPERTY',   text: 'rent  |  lock  |  unlock  |  pick  |  upgrade lock  |  sleep' },
  { cat: 'CHARACTER',  text: 'stats  skills  raise [stat]  mutations  ideologies' },
  { cat: 'SOCIAL',     text: 'talk <npc>  |  say <message>  |  who  |  whisper/tell <player> <msg>' },
  { cat: 'WORLD',      text: 'map  |  switch on/off <light>  |  turn on/off <light>' },
  { cat: 'POSTURE',    text: 'sit  |  sit on <furniture/floor>  |  lie  |  lie on <furniture>  |  kneel  |  stand' },
  { cat: 'EMOTES',     text: 'smile  frown  laugh  cry  sigh  nod  shake  dance  pace  stretch  wave  shrug  point' },
  { cat: 'INTERACT',   text: 'lean on <furniture>  |  greet [player]  |  follow <player>  |  reflect' },
  { cat: 'OBSERVE',    text: 'look sky  |  look ground  |  look distance  |  examine surroundings' },
  { cat: 'INFO',       text: 'look  |  look <me/item/player>  |  examine <thing>  help' },
];

// `help <thing>` — the affordance list for a specific item or piece of furniture,
// drawn from the same source examine uses (itemActionVerbs / furnitureVerbs), so
// "what can I do with this" is one answer everywhere. Returns null when nothing
// in reach matches, so cmdHelp can fall back to the general command reference.
async function cmdTargetHelp(targetStr, player) {
  const render = (name, entries) => {
    let msg = `<span class="help-header">${name.toUpperCase()}</span>\n`;
    if (!entries.length) {
      msg += `\n<span class="text-dim">Nothing special to do with this. Try</span> examine ${name.toLowerCase()}<span class="text-dim">.</span>`;
      return { type: 'help', message: msg };
    }
    msg += `\n<span class="text-dim">Things you can do:</span>\n`;
    msg += entries.map(e =>
      `  <span class="action-link" data-action="${e.verb}" data-target="${escAttr(e.target)}">${e.verb} ${e.target}</span>`
    ).join('\n');
    return { type: 'help', message: msg };
  };

  // Inventory item first, then furniture in the current zone.
  const { rows } = await query(
    `SELECT pi.is_equipped, i.* FROM player_inventory pi JOIN items i ON i.id=pi.item_id
     WHERE pi.player_id=$1 AND pi.container_id IS NULL AND i.name ILIKE $2 LIMIT 1`,
    [player.id, `%${targetStr}%`]
  );
  if (rows.length) {
    const it = rows[0];
    return render(it.name, itemActionVerbs(it).map(v => ({ verb: v, target: it.name })));
  }
  // Same rule as examine: while a piece is wearing another shape for this
  // viewer, the new name is the one their smart bar has to answer to.
  const tf = findTransformByName(player.id, targetStr);
  const furnPat = `%${targetStr}%`;
  const hit = tf
    ? getFurnitureById(tf.furnitureId)
    : getZoneFurniture(player.current_zone).find(r => ilike(r.name, furnPat));
  if (hit) {
    const f = tf ? { ...hit, name: tf.name } : hit;
    const n = f.name.toLowerCase();
    return render(f.name, furnitureVerbs(f, player).map(v => ({ verb: v, target: verbTarget(v, n) })));
  }
  return null;
}

async function cmdHelp(args, player) {
  const target = (args || []).join(' ').trim();
  if (target) {
    // A registered SYSTEM topic wins, but only on an exact name — otherwise
    // `help cooking oil` would be shadowed by the `cooking` topic instead of
    // reaching the bottle in your pack.
    const topic = getHelpTopic(target);
    if (topic) {
      return { type: 'help', message: `<span class="help-header">${topic.name.toUpperCase()}</span>\n${topic.build(player)}` };
    }
    const specific = await cmdTargetHelp(target, player);
    if (specific) return specific;
    // Nothing in reach matched — fall through to the general command reference.
  }
  const escLt = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let msg = `<span class="help-header">COMMANDS</span>\n`;
  for (const g of HELP_GROUPS) {
    const pad = ' '.repeat(Math.max(1, 12 - g.cat.length));
    msg += `\n<span class="help-category">${g.cat}</span>${pad}${escLt(g.text)}`;
  }
  msg += `\n<span class="help-category">HELP</span>      help &lt;item/furniture&gt;   <span class="text-dim">— what you can do with a specific thing</span>`;
  const topics = listHelpTopics();
  if (topics.length) {
    msg += `\n<span class="help-category">GUIDES</span>    ${topics.map(t => `help ${t.name}`).join('  |  ')}`;
  }
  if (player?.role === 'admin') {
    msg += `\n<span class="help-category">ADMIN</span>      @admin   <span class="text-dim">— open the admin command reference (@ = admin · / = player · . = bookkeeping)</span>`;
  }
  return { type:'help', message: msg };
}

async function cmdRaise(args, player) {
  await ensureTunables();
  const statName = args[0]?.toLowerCase();

  const { rows } = await query(
    'SELECT stat_brawn, stat_reflexes, stat_endurance, stat_brains, stat_cool, stat_senses FROM players WHERE id=$1',
    [player.id]
  );
  const p = rows[0];

  if (!statName) {
    const { net } = await getNetXp(player.id);
    let msg = `<span class="help-header">EXPERIENCE — ${Math.floor(net)} XP available</span>\n\n`;
    for (const stat of RAISABLE_STATS) {
      const cur = p[`stat_${stat}`] || 0;
      const cost = statCost(cur);
      msg += `  ${stat.padEnd(12)} ${String(cur).padStart(2)}  →  ${cost} XP\n`;
    }
    msg += `\nUsage: raise <stat>`;
    return { type: 'help', message: msg };
  }

  const result = await raiseStat(player.id, statName);
  if (result.error) return { type: 'error', message: result.error };

  player[result.col] = result.to;

  const update = { [result.col]: result.to };
  if (result.hp_max !== undefined) {
    player.hp = result.hp;
    player.hp_max = result.hp_max;
    update.hp = result.hp;
    update.hp_max = result.hp_max;
  }

  const msg = `You invest ${result.cost} XP improving your ${result.stat} (${result.from} → ${result.to}).\nXP remaining: ${Math.floor(result.net_remaining)}`;
  return { type: 'raise', message: msg, player_update: update };
}


// `smell` — the room-level sense.
//
// Deliberately NOT a second `examine`. Looking needs you to name a thing;
// tasting needs you to be holding it. Smell is the only channel that reaches the
// whole room at once and works on things that aren't yours — someone else's pan
// burning, a floor somebody pissed on, whatever is hanging in the air. That's
// its entire niche, and it's why it's vague on purpose: it never reports a
// quality band or a seasoning level, because those belong to the senses that
// cost you something to use.
//
// The engine owns the SENSE and the two substrates it reads (stains, air taint).
// Everything else that has a smell contributes through `zone.smells`, which is a
// gather hook precisely because a kitchen can stink of three things at once.
// `source` is what a sense verb quotes back when this is the thing that
// overwhelmed you — see `overloadText`. A contribution without one still works
// and falls through to the generic line.
const STAIN_SMELLS = {
  feces:  { text: 'the flat, sweet reek of shit', strength: 9, source: 'feces' },
  urine:  { text: 'the sharp ammoniac bite of piss', strength: 8, source: 'urine' },
  vomit:  { text: 'sour vomit, going stale', strength: 8, source: 'vomit' },
  blood:  { text: 'the wet penny smell of blood', strength: 6, source: 'blood' },
  grease: { text: 'old grease, gone tacky', strength: 4, source: 'burning' },
  // MIS and butchering both stain floors that nothing could smell until now.
  ejaculate: { text: 'the flat bleach note of somebody\'s good time', strength: 5, source: 'sex', misOnly: true },
  chem:   { text: 'spilled solvent, still evaporating', strength: 6, source: 'chem' },
  fish:   { text: 'fish guts, warming', strength: 6, source: 'fish' },
  // The floor counterpart to hygiene's `booze` contaminant: a drink somebody
  // threw lands on a person AND on the boards under them.
  booze:  { text: 'spilled liquor, gone sticky underfoot', strength: 5, source: 'chem' },
};

const AIR_SMELLS = {
  fart:  { source: 'feces', lines: ['a fart, recent and unclaimed', 'somebody has farted, and not subtly', "a wall of flatulence that hasn't finished with the room"] },
  smoke: { source: 'burning', lines: ['smoke', 'smoke, thick enough to taste', 'enough smoke to sting'] },
};

// BODIES. The reason a sharpened sense is worth having rather than merely
// atmospheric: a creature is a smell source, and smell does not care whether you
// can see it. In an unlit room, behind a door, or when something is keeping out
// of sight, this is the channel that still reports it — which is exactly the
// question `look` cannot answer.
//
// Baseline gets the overwhelming stuff only: someone who has soiled themselves,
// a crowd, the sheer animal reek of something big and unwashed. Acuity is what
// turns "somebody has been in here" into "three people, one of them bleeding".
function creatureSmells(zone, player, acuity) {
  const out = [];
  const others = getZonePlayers(zone.id).filter(p => p.id !== player.id);
  const npcs = getZoneNpcs(zone.id) || [];
  const enemies = getZoneEnemies(zone.id) || [];

  // Anyone in a state they cannot hide. Strong enough that a normal nose gets it.
  for (const c of [...others, ...npcs]) {
    const ap = c.appearance_data || {};
    if (ap.soiled_state) {
      out.push({ text: `somebody here has had an accident and is standing in it`, strength: 9, source: 'feces' });
      break;
    }
  }
  for (const c of [...others, ...npcs]) {
    if (c.covered_in_blood || (c.hp != null && c.hp_max && c.hp / c.hp_max < 0.35)) {
      out.push({ text: acuity >= 2 ? `blood, fresh, and it's coming off somebody standing here` : `blood somewhere close`, strength: 6, source: 'blood' });
      break;
    }
  }

  // Everything ELSE that's on a body — filth worked into clothing, sweat, and
  // plain unwashedness. The hygiene substrate owns the table; this just asks.
  // Deduped across the room, so a crowd of filthy people is one report, loudest
  // wins (`perceive` would otherwise spend the whole band on identical lines).
  out.push(...creatureFilthSmells([...others, ...npcs], player, acuity));

  // Bodies as bodies. The count only resolves for a sense sharp enough to pick
  // individuals out of a crowd — otherwise it's just "people".
  const bodies = others.length + npcs.length;
  if (bodies > 0) {
    out.push({
      text: acuity >= 1 && bodies > 1
        ? `${bodies} people, close enough to tell apart`
        : bodies > 3 ? `a press of unwashed bodies` : `somebody else is in here`,
      // A crowd is obvious; one quiet person is not, and that's the gap acuity fills.
      strength: bodies > 3 ? 6 : 3,
      source: 'bodies',
    });
  }

  // THE DEAD. The one thing in the game that reaches the top of the scale, and
  // the reason there's no acuity gate on overload: a room with bodies piled in
  // it takes an ordinary nose apart, never mind a sharpened one. One is grim;
  // four is an event you don't walk into twice.
  const dead = zone.corpses?.size || 0;
  if (dead) {
    out.push({
      text: dead >= 4 ? `the dead, and a great many of them` : dead > 1 ? `the sweet thick smell of bodies going off` : `something dead in here`,
      // A pile of bodies sits ABOVE the ordinary-person threshold, not level
      // with it — so it takes everyone, and shrugging it off needs a real seal
      // rather than a token one.
      strength: dead >= 4 ? EXTREME + 2 : dead > 1 ? 9 : 7,
      source: 'corpses',
    });
  }

  // Something that isn't a person. This is the tactical payoff — it fires in the
  // dark, and it fires before whatever it is has decided to be seen.
  if (enemies.length) {
    out.push({
      text: acuity >= 2 && enemies.length === 1
        ? `something that isn't a person, and it's close: ${enemies[0].name}`
        : enemies.length > 2 ? `rank animal musk, several of them, and this is their room` : `something rank and alive that isn't a person`,
      strength: 4 + Math.min(3, enemies.length),
    });
  }
  return out;
}

async function cmdSmell(args, raw, player) {
  const zone = getZone(player.current_zone);
  if (!zone) return { type: 'error', message: `You can't smell anything here.` };

  const acuity = await acuityFor(player, 'smell');
  const band = perceptionBand(acuity);
  const found = creatureSmells(zone, player, acuity);

  // Stains on the floor. More of them is worse, and it says so.
  for (const [type, count] of Object.entries(zone.stains || {})) {
    const s = STAIN_SMELLS[type];
    if (!s || !count) continue;
    // A MIS-shaped smell is withheld from anyone who hasn't opted in — it would
    // otherwise be the tell that the whole surface exists.
    if (s.misOnly && !isMisActive(player)) continue;
    found.push({
      text: count > 2 ? `${s.text}, more than one incident's worth` : s.text,
      strength: s.strength + Math.min(2, count - 1),
      source: s.source,
    });
  }

  // Whatever's hanging in the air, fading as it goes.
  for (const { type, n, age } of zoneAir(player.current_zone)) {
    const air = AIR_SMELLS[type];
    if (!air) continue;
    found.push({
      text: age > 0.6 ? `${air.lines[0]}, mostly faded now` : air.lines[Math.min(n, air.lines.length) - 1],
      strength: 7 + n - Math.round(age * 3),
      source: air.source,
    });
  }

  // Everything else in the game that has an opinion about how the room smells.
  const contributed = await gatherHook('zone.smells', zone, player);
  for (const c of contributed) {
    if (typeof c === 'string') found.push({ text: c, strength: 5 });
    else if (c?.text) found.push({ text: c.text, strength: Number(c.strength) || 5, source: c.source || null });
  }

  // ACUITY decides the floor and the cap — not whether contributors ran. Every
  // faint thing above was generated either way; a normal nose simply throws it
  // away. That's what makes a sharpened sense deepen content that already
  // exists instead of needing its own.
  const top = perceive(found, band);
  const note = acuityNote(acuity, 'sense of smell');

  // You, before the early return. A clean room used to swallow this line whole:
  // wet yourself in a room with nothing else in it and the game told you the air
  // was fine, because the only report about YOUR body was computed after the
  // "nothing here" exit. The room being clean is precisely when it matters.
  const own = bodyOdourSelf(player);

  if (!top.length) {
    const nothing = acuity < 0
      ? `You breathe in and get almost nothing. Something is wrong with your nose.`
      : `You breathe in. Nothing worth reporting, which around here counts as good news.`;
    return { type: 'output', message: own
      ? `You breathe in.\n  <span class="text-dim">${own}</span>`
      : nothing };
  }

  const lines = top.map(s => `  ${s.text[0].toUpperCase()}${s.text.slice(1)}.`);
  if (note) lines.push(`  <span class="text-dim">${note}</span>`);

  // The cost. A sharp nose can't look away from something foul, and saturating
  // it leaves you perceiving LESS than an ordinary person for a while. This is
  // the counter to the build, and it fires on the way in — you don't get the
  // information and then decide whether to pay.
  // ...and it names what did it. A keen nose is the character who knows the
  // difference between a corpse and a blocked drain, so the moment their sense
  // fails is the worst possible moment to go vague about the cause.
  if (wouldOverload(acuity, top[0]?.strength)) {
    applyEffect(player, OVERLOAD_STATUS, 20);
    lines.push(`  <span style="color:var(--red)">${overloadText('smell', top[0]?.source)}</span>`);
  }

  // And the one contributor the room pass deliberately skipped: you. Always last,
  // always reported regardless of acuity — you don't need a good nose to know.
  if (own) lines.push(`  <span class="text-dim">${own}</span>`);

  return { type: 'output', message: `You breathe in.\n${lines.join('\n')}` };
}

// `listen` — the sense that reaches through walls.
//
// Smell answers "what is in this room that I can't see". Hearing answers the
// question neither smell nor sight can: WHAT IS HAPPENING SOMEWHERE ELSE. That's
// its whole reason to exist as a separate verb, and it's why acuity buys RANGE
// here rather than only sensitivity — a sharp ear hears the fight one room over
// and knows which way to run.
//
// The propagation is not reinvented: `getSoundReach` already walks zone exits
// with inverse-square falloff and door muffling, and has been doing it for
// overflying aircraft since before this existed. A closed door genuinely
// deadens what you hear through it.
const LISTEN_BASE_LOUDNESS = 3;   // ~1 room out for an ordinary ear

// Hard cap on how many zones a single `listen` will interrogate.
//
// `getSoundReach` is honest about distance, and in an open district at high
// acuity it legitimately returns 42 zones. Multiply that by a `gatherHook` fan
// out to every plugin and you have built a fan-out with no ceiling on an
// uncooldowned verb — which is precisely the shape of the query-per-sniff bug
// this system already had once.
//
// So: nearest N only. Beyond that the sounds are too faint to have survived the
// perception floor anyway, so the cap costs nothing real.
//
// THE CONTRACT FOR `zone.sounds` CONTRIBUTORS: in-memory only. No queries, no
// awaits on IO. You are being called up to LISTEN_MAX_ZONES times per verb, and
// the cooking contributor is the model — it reads a Map the plugin already keeps
// for its own purposes. Same rule as `zone.smells`.
const LISTEN_MAX_ZONES = 12;

// Which way a heard zone lies, so a sound is actionable rather than ambient.
function bearingTo(zone, targetId) {
  for (const { dir, target } of allExits(zone)) if (target === targetId) return dir;
  return null;
}

export async function cmdListen(args, raw, player) {
  const zone = getZone(player.current_zone);
  if (!zone) return { type: 'error', message: `You can't hear anything here.` };

  const acuity = await acuityFor(player, 'hearing');
  const band = perceptionBand(acuity);
  // Each point of acuity is worth real distance, not just sensitivity.
  const reach = getSoundReach(player.current_zone, LISTEN_BASE_LOUDNESS + acuity * 2);

  // Nearest first, then capped — so the cap drops the faintest, most distant
  // rooms rather than whichever ones the traversal happened to visit last.
  const audible = [...reach.entries()].sort((a, b) => a[1] - b[1]).slice(0, LISTEN_MAX_ZONES);

  const found = [];
  for (const [zoneId, dist] of audible) {
    const there = getZone(zoneId);
    if (!there) continue;
    const here = zoneId === player.current_zone;

    // Bodies make noise. In your own room that's barely worth saying; through a
    // wall it is the single most useful thing you can learn.
    const bodies = getZonePlayers(zoneId).filter(p => p.id !== player.id).length + (getZoneNpcs(zoneId) || []).length;
    const beasts = (getZoneEnemies(zoneId) || []).length;
    if (bodies) found.push({ zoneId, dist, strength: (bodies > 3 ? 7 : 4) - dist,
      text: bodies > 3 ? `a lot of people moving about` : bodies > 1 ? `people talking, more than one` : `somebody moving quietly` });
    if (beasts) found.push({ zoneId, dist, strength: 6 - dist, source: 'beast',
      text: beasts > 2 ? `several things moving that don't move like people` : `something moving wrong, too heavy, too low` });

    // THE CHEAP QUERY. Bodies are already in memory, so those are free above —
    // but asking every plugin what a zone sounds like is a fan-out, and paying
    // it for a dozen zones when eleven of them are empty rooms is the waste.
    // Sources of ongoing noise register their zone (sounds.js), so this is an
    // O(1) Map hit that skips the hook entirely for anywhere silent. A listen in
    // a quiet street now costs zero hook calls; next to a kitchen it costs one.
    if (!isNoisy(zoneId)) continue;

    const contributed = await gatherHook('zone.sounds', there, player, { distance: dist, here });
    for (const c of contributed) {
      if (typeof c === 'string') found.push({ zoneId, dist, text: c, strength: 5 - dist });
      else if (c?.text) found.push({ zoneId, dist, text: c.text, strength: (Number(c.strength) || 5) - dist, source: c.source || null });
    }
  }

  const top = perceive(found, band);
  const note = acuityNote(acuity, 'hearing');

  if (!top.length) {
    return { type: 'output', message: acuity < 0
      ? `You listen, and the world arrives muffled and far away. Nothing useful in it.`
      : `You listen. Nothing but the sound of the place itself.` };
  }

  const lines = top.map(s => {
    if (s.zoneId === player.current_zone) return `  ${s.text[0].toUpperCase()}${s.text.slice(1)}.`;
    const dir = bearingTo(zone, s.zoneId);
    // Only a sharp ear resolves a direction; everyone else knows it's not here.
    const where = dir && acuity >= 1 ? `, ${dir} of here` : s.dist > 1 ? `, somewhere further off` : `, through the wall`;
    return `  ${s.text[0].toUpperCase()}${s.text.slice(1)}${where}.`;
  });
  if (note) lines.push(`  <span class="text-dim">${note}</span>`);

  if (wouldOverload(acuity, top[0]?.strength)) {
    applyEffect(player, OVERLOAD_STATUS, 20);
    lines.push(`  <span style="color:var(--red)">${overloadText('hearing', top[0]?.source)}</span>`);
  }
  return { type: 'output', message: `You stop, and listen.\n${lines.join('\n')}` };
}

// `attune <sense>` — which sense is yours.
//
// The stat makes you sharp; this decides what you are sharp AT. Free the first
// time, because a player crossing the threshold shouldn't have to know the
// system exists to benefit from it. Changing it afterwards is surgery, and needs
// a clinic — the choice is meant to be an identity, not a loadout.
function atClinic(player) {
  const zone = getZone(player.current_zone);
  if (zone?.flags?.clinic || zone?.flags?.surgery) return true;
  // Name-matched as well as flagged, the same way `isToilet` works — content
  // routinely ships a clinic without anyone remembering to tag it.
  return getZoneFurniture(player.current_zone)
    .some(f => f.flags?.clinic || f.flags?.surgery || /\b(surgery|operating table|autodoc|medbay)\b/i.test(f.name || ''));
}

async function cmdAttune(args, raw, player) {
  const want = (args[0] || '').toLowerCase();
  const stat = Number(player.stat_senses) || 0;
  const current = player._senseDominant || null;

  if (!want) {
    return { type: 'output', message: current
      ? `Your ${current} is the sense you live through${player._senseSecond ? `, with your ${player._senseSecond} a distant second` : ''}. (attune <${SENSES.join('|')}>)`
      : `Nothing about you is sharper than anything else. (attune <${SENSES.join('|')}>)` };
  }
  if (!SENSES.includes(want)) {
    return { type: 'error', message: `That isn't a sense. Try: ${SENSES.join(', ')}.` };
  }
  if (stat < 3) {
    return { type: 'error', message: `You're an ordinary animal with ordinary equipment. Raise your senses and come back.` };
  }
  if (want === current) return { type: 'error', message: `That's already the one.` };
  if (current && !atClinic(player)) {
    return { type: 'error', message: `You can't rewire what your own head pays attention to by deciding to. That's a clinic job.` };
  }

  // Second is whatever the dominant WAS — you don't lose the old one entirely,
  // it just stops being the one you live through.
  const second = current || null;
  player._senseDominant = want;
  player._senseSecond = second;
  await setFlags(player, [[DOMINANT_FLAG, want], [SECOND_FLAG, second || '']]);
  return { type: 'output', message: current
    ? `It takes a while, and it isn't pleasant. When it clears, your ${want} is the loud one and your ${second} has stepped back.`
    : `You stop trying to notice everything, and start noticing one thing. Your ${want} comes forward.` };
}

export const handlers = {
  smell:    (args, raw, player) => cmdSmell(args, raw, player),
  listen:   (args, raw, player) => cmdListen(args, raw, player),
  attune:   (args, raw, player) => cmdAttune(args, raw, player),
  sniff:    (args, raw, player) => cmdSmell(args, raw, player),
  examine:  (args, raw, player, broadcast) => cmdExamine(args.join(' '), player, broadcast),
  stats:    (args, raw, player) => cmdStats(player),
  skills:   (args, raw, player) => cmdSkills(player),
  help:     (args, raw, player) => cmdHelp(args, player),
  corpses:  (args, raw, player) => cmdCorpses(player),
  teleport: (args, raw, player, broadcast) => cmdTeleport(args.join(' '), player, broadcast),
  raise:    (args, raw, player) => cmdRaise(args, player),
  spawn:    (args, raw, player, broadcast) => cmdSpawn(args, player, broadcast),
  spawnenemy: (args, raw, player, broadcast) => cmdSpawnEnemy(args, player, broadcast),
  sethome:  (args, raw, player) => cmdAdminSetHome(args, player),
  evict:    (args, raw, player) => cmdEvict(args, player),
  reincarnate: (args, raw, player) => cmdReincarnate(args, player),
  admin:    (args, raw, player) => cmdAdmin(player),
};

// Lighting controls are owned by the lighting plugin (registered as specialized
// actions); exported here so that plugin can delegate to the engine logic.
export { cmdSwitch, cmdTurn };

// Exported for plugins that want to alias a verb onto examine for one object
// (the prologue's `read holosign`) rather than re-describing it themselves.
export { cmdExamine };
