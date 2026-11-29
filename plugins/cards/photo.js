// THE PHOTOGRAPH ON AN ARCHIDECK CARD: who is in it, what they have on, and how they stand, frozen at strike.
//
// The pose and camera are client/shared/archideck.js rollPhoto; this file supplies the subject. It's the one place
// in the plugin that reaches into how people are drawn, and every source it reads is a pure shared module or the
// subject's own row:
//
//   · a PLAYER is their body (player-figure.js playerFigure, off the MORPHEX columns) plus what they have on at the
//     terminal (paper-doll.js figureWorn, the Pack's own reading of a worn row), merged exactly as the Room Stage
//     dresses them (room-stage.js selfBody). The card is printed in the clothes they were wearing when it was
//     minted, and a week later they can be in rags and the card is still the night the coat was new.
//   · an NPC is their settled look (figure-text.js npcFigure: an authored flags.figure, or the clothes read out of
//     their description and clothing_layers, in work clothes when they work) and their id, which keys whatever the
//     look leaves to the roll, so they're dressed on the card as they are in their flat.
//   · a PET is the bestiary's cat in its own coat (content/pets look).
//   · an ENEMY is its id: gl/bestiary.js holds a recipe for every one.
//
// Pure: it takes rows and returns data. index.js passes it what it has already read.
import { rollPhoto, petPhotoLook } from '../../client/shared/archideck.js';
import { playerFigure, lookOfPlayer } from '../../client/shared/player-figure.js';
import { figureWorn } from '../../client/shared/paper-doll.js';
import { npcFigure } from '../../client/shared/figure-text.js';
import { getItem } from '../../server/engine/items-cache.js';

const LAYER_N = { underwear: 1, outerwear: 2, armor: 3 };

// One worn row as the Pack reads it (plugins/roomstage pack.js packRow): only the keys figureWorn and garmentOf use.
export function wornRow(r, it) {
  const t = it?.tags || {};
  if (!t.slot) return null;
  const out = { name: it.name || '', slot: t.slot, worn: true,
    layer: r.layer ? Number(r.layer) : (LAYER_N[t.layer] || (t.slot === 'weapon_hand' || t.slot === 'accessory' ? 0 : 2)) };
  if (Array.isArray(t.covers)) out.covers = t.covers.filter((s) => typeof s === 'string');
  if (typeof t.weapon_skill === 'string') out.skill = t.weapon_skill;
  if (t.wear_look && typeof t.wear_look === 'object') out.look = t.wear_look;
  return out;
}

/** A player's photograph: `equipped` the player_inventory rows the mint already read. */
export function playerPhoto(player, equipped, rarity, seed) {
  const sex = player.biological_sex === 'female' ? 'female' : 'male';
  const rows = [];
  let weapon = null;
  for (const r of equipped || []) {
    const row = wornRow(r, getItem(r.item_id));
    if (!row) continue;
    rows.push(row);
    if (row.slot === 'weapon_hand' && row.skill) weapon = row.skill;
  }
  const base = playerFigure(lookOfPlayer(player)) || {};
  const figure = { ...base, ...figureWorn(rows, { sex, skin: base.skin || null }) };
  return rollPhoto({ kind: 'figure', id: String(player.id), sex, figure }, { rarity, seed, weapon });
}

/** An NPC's photograph, or a pet's when `pet` is its content/pets row. */
export function npcPhoto(npc, rarity, pet = null) {
  if (pet) return rollPhoto({ kind: 'cat', look: petPhotoLook(pet.look || {}) }, { rarity, seed: `npc:${npc.id}` });
  const sex = npc.sex === 'female' ? 'female' : 'male';
  let figure = null;
  try { figure = npcFigure(npc); } catch { figure = null; }
  return rollPhoto({ kind: 'figure', id: String(npc.id), sex, ...(figure ? { figure } : {}) }, { rarity, seed: `npc:${npc.id}` });
}

/** An enemy's photograph: its bestiary recipe by id. */
export function enemyPhoto(enemy, rarity) {
  return rollPhoto({ kind: 'enemy', ref: String(enemy.id) }, { rarity, seed: `enemy:${enemy.id}` });
}
