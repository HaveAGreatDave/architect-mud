// Dumbwaiter: a service lift between two rooms (README.md).
//
// Two containers, each with `flags.hoist_to` naming the other. `send` swaps what's in them with one UPDATE, and tells both
// rooms. Nothing is kept here: the contents are the containers' own player_inventory rows.
import { query } from '../../server/models/db.js';
import { getZoneFurniture, getFurnitureById } from '../../server/engine/world.js';
import { sendToZone } from '../../server/engine/messaging.js';

const SKIP = new Set(['the', 'a', 'an', 'up', 'down', 'off']);
const out = (message) => ({ type: 'output', message });
const err = (message) => ({ type: 'error', message });

// The lift in this room the words mean: with none typed, the only one there.
export function hoistHere(zoneId, words = []) {
  const lifts = getZoneFurniture(zoneId).filter((f) => f.flags?.hoist_to);
  const said = words.map((w) => String(w).toLowerCase()).filter((w) => w && !SKIP.has(w));
  if (!said.length) return lifts[0] || null;
  return lifts.find((f) => { const name = [f.name, ...(f.flags.aliases || [])].join(' ').toLowerCase(); return said.every((w) => name.includes(w)); }) || null;
}

// The other end, when it's one: a container that points back.
export function farEnd(lift) {
  const far = getFurnitureById(lift.flags.hoist_to);
  const ok = (f) => f?.object_type === 'container' && !f.flags?.vendor_stock;
  return ok(far) && ok(lift) && far.flags?.hoist_to === lift.id && far.id !== lift.id ? far : null;
}

async function cmdSend(args, raw, player) {
  if (!getZoneFurniture(player.current_zone).some((f) => f.flags?.hoist_to)) return undefined;
  const lift = hoistHere(player.current_zone, args);
  if (!lift) return err('Send what? The lift is the only thing here that goes anywhere.');
  const far = farEnd(lift);
  if (!far) return err('You press the button. The motor hums and nothing moves. It\'s stuck.');
  const { rows } = await query(
    `UPDATE player_inventory SET container_id = CASE WHEN container_id = $1 THEN $2 ELSE $1 END
      WHERE container_id IN ($1, $2) RETURNING container_id`, [lift.id, far.id]);
  const went = rows.filter((r) => r.container_id === far.id).length, came = rows.length - went;
  const n = (k) => (k === 1 ? 'one thing' : `${k} things`);
  sendToZone(player.current_zone, { type: 'output', message: `${player.handle} shuts the hatch on ${lift.name} and presses the button. The motor hums.` }, player.id);
  sendToZone(far.zone_id, { type: 'output', message: went ? `A bell rings. The hatch on ${far.name} slides open with ${n(went)} inside.` : `A bell rings. The hatch on ${far.name} slides open. It's empty.` });
  return out(`You shut the hatch and press the button. The motor hums and a bell rings at the other end. ${went ? `${n(went)[0].toUpperCase()}${n(went).slice(1)} went.` : 'It went empty.'}${came ? ` ${n(came)[0].toUpperCase()}${n(came).slice(1)} came back.` : ''}`);
}

export const commands = { send: cmdSend };
// offered on the piece itself: a button in a room, an action on examine
export const specializedActions = [{ verb: 'send', requiredFlag: 'hoist_to', handler: null }];
console.log('[dumbwaiter] Plugin loaded.');
