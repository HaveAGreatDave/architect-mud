// THE CATALOGUE: a clear plastic binder of card pockets, for keeping cards in and leaving out to be looked through.
//
// A catalogue is an ordinary item (`card_catalogue`) while it's carried, and its pockets are its own row's
// custom_data.cards: a list of card ids, in the order they were slotted. Slotting a card takes one copy off your
// shelf (card_holdings); taking it out puts it back on the shelf of whoever takes it out. So a card in a catalogue
// is a card nobody has on their shelf, and a catalogue given away gives its cards away with it.
//
// SET OUT, it's a piece of furniture on a table: `catalogue set` turns the carried row into a player-placed
// furniture row (origin 'player', a furn_<8hex> id, the content pipeline never touches it, as the furnishing
// plugin's pieces) lying on a table, desk or counter in the room, its pockets moved into flags.cards. Anybody in the
// room can `thumb` it, which opens the viewer (client panels/card-catalogue.js) on the same server-rendered faces
// the shelf uses; only the one who set it out can pick it up again, or change what's in it. It isn't drawn as a
// piece of its own on the Room Stage (look.drawn false): it's a thing on the table, not furniture beside it.
//
// No tick and no hot path: every read here is one typed verb, and the cards come back in one query.
import { randomUUID } from 'crypto';
import { query } from '../../server/models/db.js';
import { getZoneFurniture, insertFurniture, updateFurniture, deleteFurnitureWhere } from '../../server/engine/world.js';
import { giveItemById } from '../../server/engine/inventory.js';
import { emit } from '../../server/engine/events.js';
import { logRender } from '../../server/engine/minigame.js';
import { escapeHtml as esc } from '../../server/engine/html.js';

export const CATALOGUE_ITEM = 'card_catalogue';
export const POCKETS_PER_PAGE = 9;
export const CATALOGUE_POCKETS = 54;        // six pages of nine
// what a catalogue can be set out on: a surface somebody would leave a binder lying on
const SURFACE_RE = /\b(table|desk|counter|bar|bench|sideboard|dresser|nightstand|shelf|ottoman|chest|cabinet|workbench)\b/i;
const MAX_OUT_PER_ROOM = 6;

const cdOf = (r) => {
  let cd = r?.custom_data;
  if (typeof cd === 'string') { try { cd = JSON.parse(cd); } catch { cd = null; } }
  return cd && typeof cd === 'object' ? cd : {};
};
const idsOf = (list) => (Array.isArray(list) ? list.map(Number).filter((n) => Number.isInteger(n) && n > 0) : []);

async function carried(playerId) {
  const { rows } = await query(
    `SELECT id, custom_data FROM player_inventory WHERE player_id=$1 AND item_id=$2 AND container_id IS NULL ORDER BY id`,
    [playerId, CATALOGUE_ITEM]);
  return rows.map((r) => ({ kind: 'carried', id: r.id, cards: idsOf(cdOf(r).cards), title: cdOf(r).title || null }));
}
function setOut(zoneId) {
  return getZoneFurniture(zoneId).filter((f) => f.flags?.card_catalogue)
    .map((f) => ({ kind: 'out', id: f.id, piece: f, cards: idsOf(f.flags.cards), title: f.flags.title || null, owner: f.owner_id, on: f.flags.on || null }));
}
// "catalogue", "catalogue 2", "catalogue on the coffee table", "Dee's catalogue": the first that matches
function pickOne(list, word = '') {
  const w = String(word || '').trim().toLowerCase();
  if (!w || /^(it|catalogue|catalog|binder|the catalogue)$/.test(w)) return list[0] || null;
  const n = parseInt(w, 10);
  if (Number.isInteger(n) && n >= 1 && n <= list.length) return list[n - 1];
  return list.find((c) => (c.on && w.includes(c.on.toLowerCase())) || (c.title && c.title.toLowerCase().includes(w))) || list[0] || null;
}
async function saveCards(cat, cards) {
  if (cat.kind === 'carried') {
    await query(`UPDATE player_inventory SET custom_data = jsonb_set(COALESCE(custom_data, '{}'::jsonb), '{cards}', $2::jsonb) WHERE id=$1`, [cat.id, JSON.stringify(cards)]);
  } else {
    await updateFurniture(cat.id, { flags: JSON.stringify({ ...cat.piece.flags, cards }) });
  }
}

// The faces in one query, in pocket order (a card struck again after a reset has a new id; an id that's gone is a
// pocket gone empty, and drops out of the list).
async function facesOf(ids, renderCard) {
  if (!ids.length) return [];
  const { rows } = await query('SELECT * FROM cards WHERE id = ANY($1)', [ids]);
  const by = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => by.get(id)).filter(Boolean).map((r) => ({ id: r.id, name: r.subject_name, rarity: r.rarity, kind: r.subject_type, face: renderCard(r) }));
}

function where(cat) { return cat.kind === 'carried' ? 'in your hands' : `on the ${cat.on || 'table'}`; }

export function makeCatalogueVerbs({ renderCard, invalidatePool }) {
  // ── catalogue ──────────────────────────────────────────────────────────────
  async function cmdCatalogue(args, raw, player, broadcast) {
    const words = (args || []).join(' ').trim();
    const [op0, ...rest] = words.split(/\s+/);
    const op = (op0 || '').toLowerCase(), tail = rest.join(' ').trim();
    const mine = await carried(player.id), here = setOut(player.current_zone);

    if (!op) {
      if (!mine.length && !here.length) return { type: 'output', message: 'You have no catalogue, and nobody has left one out here. A card machine sells them.' };
      const lines = ['<span class="card-shelf-head">Catalogues</span>'];
      mine.forEach((c, i) => lines.push(`Yours${mine.length > 1 ? ` (${i + 1})` : ''}: ${c.cards.length} of ${CATALOGUE_POCKETS} pockets filled. <span class="action-link" data-action="cmd" data-cmd="thumb mine${mine.length > 1 ? ' ' + (i + 1) : ''}">Look through it</span>`));
      here.forEach((c, i) => lines.push(`Lying on the ${esc(c.on || 'table')}: ${c.cards.length} cards. <span class="action-link" data-action="cmd" data-cmd="thumb ${i + 1}">Thumb through it</span>`));
      lines.push('<span class="text-dim">catalogue add &lt;card&gt; · catalogue remove &lt;card&gt; · catalogue set on &lt;table&gt; · catalogue pickup</span>');
      return { type: 'output', message: lines.join('\n') };
    }

    if (op === 'add' || op === 'slot' || op === 'put') {
      const cat = mine[0];
      if (!cat) return { type: 'error', message: "You aren't carrying a catalogue to put it in." };
      if (!tail) return { type: 'error', message: 'Slot which card? (`catalogue add <name>`)' };
      if (cat.cards.length >= CATALOGUE_POCKETS) return { type: 'error', message: 'Every pocket in it is full.' };
      const { rows } = await query(
        `SELECT h.card_id, h.qty, c.subject_name FROM card_holdings h JOIN cards c ON c.id = h.card_id
         WHERE h.player_id=$1 AND LOWER(c.subject_name) LIKE $2 ORDER BY LENGTH(c.subject_name), c.id LIMIT 1`,
        [player.id, `%${tail.toLowerCase().replace(/[%_]/g, '')}%`]);
      const hit = rows[0];
      if (!hit) return { type: 'error', message: `Nothing on your shelf matches "${esc(tail)}".` };
      // off the shelf first, guarded on the count, so two at once can't slot one card twice
      const { rows: took } = await query(`UPDATE card_holdings SET qty = qty - 1 WHERE player_id=$1 AND card_id=$2 AND qty >= 1 RETURNING qty`, [player.id, hit.card_id]);
      if (!took.length) return { type: 'error', message: "That card isn't on your shelf any more." };
      if (took[0].qty <= 0) await query('DELETE FROM card_holdings WHERE player_id=$1 AND card_id=$2 AND qty <= 0', [player.id, hit.card_id]);
      await saveCards(cat, [...cat.cards, hit.card_id]);
      return { type: 'output', message: `You slide ${esc(hit.subject_name)} into a pocket. ${cat.cards.length + 1} of ${CATALOGUE_POCKETS}.` };
    }

    if (op === 'remove' || op === 'take' || op === 'out') {
      // yours in hand, or one you set out here
      const cat = mine[0] || here.find((c) => String(c.owner) === String(player.id));
      if (!cat) return { type: 'error', message: 'You have no catalogue to take a card out of.' };
      if (!tail) return { type: 'error', message: 'Take out which card? (`catalogue remove <name>`)' };
      const faces = await facesOf(cat.cards, renderCard);
      const w = tail.toLowerCase(), card = faces.find((f) => f.name.toLowerCase() === w) || faces.find((f) => f.name.toLowerCase().includes(w));
      if (!card) return { type: 'error', message: `There's no "${esc(tail)}" in it.` };
      const left = [...cat.cards]; left.splice(left.indexOf(card.id), 1);
      await saveCards(cat, left);
      await query(`INSERT INTO card_holdings (player_id, card_id, qty) VALUES ($1,$2,1) ON CONFLICT (player_id, card_id) DO UPDATE SET qty = card_holdings.qty + 1`, [player.id, card.id]);
      return { type: 'output', message: `You work ${esc(card.name)} out of its pocket and put it back on your shelf.` };
    }

    if (op === 'set' || op === 'leave' || op === 'lay') {
      const cat = mine[0];
      if (!cat) return { type: 'error', message: "You aren't carrying a catalogue." };
      const want = tail.replace(/^(it\s+)?(out\s+)?(on|onto|upon)\s+(the\s+)?/i, '').trim().toLowerCase();
      const surfaces = getZoneFurniture(player.current_zone).filter((f) => !f.flags?.card_catalogue && SURFACE_RE.test(f.name || ''));
      const table = (want && surfaces.find((f) => f.name.toLowerCase().includes(want))) || surfaces.find((f) => /coffee table/i.test(f.name)) || surfaces[0];
      if (!table) return { type: 'error', message: "There's nothing here to lay it on. It wants a table." };
      if (here.length >= MAX_OUT_PER_ROOM) return { type: 'error', message: `There are already ${here.length} catalogues lying about in here.` };
      // ⚠ CONSUME BEFORE INSERT (furnishing's rule): the carried row goes first, so a doubled command can't make two
      const { rows: gone } = await query('DELETE FROM player_inventory WHERE id=$1 AND player_id=$2 RETURNING id', [cat.id, player.id]);
      if (!gone.length) return { type: 'error', message: "You aren't carrying a catalogue." };
      const id = 'furn_' + randomUUID().replace(/-/g, '').slice(0, 8);
      try {
        await insertFurniture({
          id, zone_id: player.current_zone, name: 'card catalogue',
          description: `A clear plastic binder of card pockets, lying open on the ${table.name}. The pockets have gone milky at the creases from being thumbed.`,
          object_type: 'decoration', origin: 'player', owner_id: String(player.id),
          flags: JSON.stringify({ card_catalogue: true, cards: cat.cards, on: table.name, title: cat.title || null, look: { drawn: false }, click_cmd: 'thumb' }),
        });
      } catch (e) {
        await giveItemById(player.id, CATALOGUE_ITEM, 1, { stack: false, customData: { cards: cat.cards } }).catch(() => {});
        console.error('[cards] catalogue set failed:', e.message);
        return { type: 'error', message: "It won't lie flat. Try again." };
      }
      emit('inventory.changed', { actor: player });
      emit('furniture.changed', { zoneId: player.current_zone, id });
      broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} leaves a card catalogue lying open on the ${table.name}.`, refresh: true }, player.id);
      return { type: 'output', message: `You leave the catalogue open on the ${esc(table.name)}. Anybody can thumb through it; only you can pick it up.` };
    }

    if (op === 'pickup' || op === 'pick' || op === 'collect') {
      const cat = here.find((c) => String(c.owner) === String(player.id));
      if (!cat) return { type: 'error', message: here.length ? "That catalogue isn't yours to pick up." : "There's no catalogue of yours lying here." };
      // ⚠ DELETE BEFORE GIVE, scoped to the owner
      const rows = await deleteFurnitureWhere(`DELETE FROM furniture WHERE id=$1 AND owner_id=$2 AND origin='player'`, [cat.id, String(player.id)]);
      if (!rows.length) return { type: 'error', message: 'Somebody got to it first.' };
      await giveItemById(player.id, CATALOGUE_ITEM, 1, { stack: false, customData: { cards: cat.cards, ...(cat.title ? { title: cat.title } : {}) } });
      emit('inventory.changed', { actor: player });
      emit('furniture.changed', { zoneId: player.current_zone, id: cat.id, gone: true });
      broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} closes a card catalogue and takes it.`, refresh: true }, player.id);
      return { type: 'output', message: `You close the catalogue and take it with you. ${cat.cards.length} cards in it.` };
    }

    if (op === 'name' || op === 'title') {
      const cat = mine[0];
      if (!cat) return { type: 'error', message: "You aren't carrying a catalogue." };
      const title = tail.replace(/[<>]/g, '').slice(0, 40);
      await query(`UPDATE player_inventory SET custom_data = jsonb_set(COALESCE(custom_data, '{}'::jsonb), '{title}', to_jsonb($2::text)) WHERE id=$1`, [cat.id, title]);
      return { type: 'output', message: title ? `You write "${esc(title)}" on the spine in marker.` : 'You rub the spine clean.' };
    }

    return { type: 'error', message: 'catalogue add &lt;card&gt; · catalogue remove &lt;card&gt; · catalogue set on &lt;table&gt; · catalogue pickup · catalogue name &lt;title&gt;' };
  }

  // ── thumb ──────────────────────────────────────────────────────────────────
  // Opens a catalogue: one set out here, or your own. The viewer is the show; `message` is the record, as the
  // pack reveal's is, so the bottom Display Mode rung still lists every card.
  async function cmdThumb(args, raw, player) {
    const word = (args || []).join(' ').replace(/^(through|thru)\s+/i, '').trim();
    const mine = await carried(player.id), here = setOut(player.current_zone);
    const cat = /^mine\b/i.test(word) ? pickOne(mine, word.replace(/^mine\s*/i, '')) : pickOne(here.length ? here : mine, word) || mine[0];
    if (!cat) return { type: 'error', message: "There's no catalogue here to thumb through." };
    const cards = await facesOf(cat.cards, renderCard);
    const own = cat.kind === 'carried' || String(cat.owner) === String(player.id);
    const owner = cat.kind === 'out' && !own ? (await query('SELECT handle FROM players WHERE id=$1', [cat.owner]).catch(() => ({ rows: [] }))).rows[0]?.handle : null;
    const list = cards.length
      ? cards.map((c) => `${esc(c.name)} <span class="text-dim">${c.rarity}</span>`).join(', ')
      : '<span class="text-dim">Every pocket is empty.</span>';
    return logRender(player, {
      type: 'card_catalogue',
      title: cat.title || (owner ? `${owner}'s catalogue` : own ? 'Your catalogue' : 'A card catalogue'),
      where: where(cat), own, pockets: CATALOGUE_POCKETS, perPage: POCKETS_PER_PAGE, cards,
      message: `You thumb through the catalogue ${where(cat)}. ${cards.length} card${cards.length === 1 ? '' : 's'}: ${list}`,
    });
  }

  return { cmdCatalogue, cmdThumb };
}
