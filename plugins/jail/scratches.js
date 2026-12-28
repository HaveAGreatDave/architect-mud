// plugins/jail/scratches.js
//
// SCRATCHING YOUR NAME IN A CELL WALL. `scratch <a few words>` puts one short line into the paint of the cell you're
// in, and it's there for whoever's locked up next. The walls are furniture rows with `flags.cell_wall`
// (scripts/content/precinct-rooms.mjs): which cell it is, the floor that counts as being in it, the bunk, and the lines
// that were always there. The client draws them (panels/room-papers.js) off `room.boards`; `read wall` says them.
//
// ⚠ IT'S PUBLIC TEXT FROM A STRANGER. So: guests can't (server/engine/guest.js), it's kept as typed and escaped once on
// the way out, control and direction characters come off it, staff see who wrote each line, and `scratch wipe` takes one
// or a whole wall off.
//
// ⚠ RAM IS WHAT'S READ. The table (`jail_scratches`) is read once at load and written one row a scratch.
import { query } from '../../server/models/db.js';
import { getZoneFurniture } from '../../server/engine/world.js';
import { emit } from '../../server/engine/events.js';
import { escapeHtml as esc } from '../../server/engine/html.js';
import { sendToZone, teachVerb } from '../../server/engine/messaging.js';
import { whereIs } from '../roomstage/index.js';

export const MOST = 8;          // lines a wall holds, over the ones that were always there
export const LONGEST = 40;      // characters in one
export const EVERY = 20000;     // ms between one player's scratches
// Where a line goes: a wall is two columns of six (room-papers.js), three places kept for what was always there
const OLD_AT = [1, 6, 11], FREE_AT = [4, 7, 2, 9, 0, 5, 10, 3];

// wall id -> Map(place -> { text, player, handle, at })
const walls = new Map();
const lastAt = new Map();       // player id -> when they last scratched something
const STAFF = new Set(['dev', 'admin', 'builder', 'designer']);
const isStaff = (p) => STAFF.has(p?.role);
let host = { zone: null, inside: () => false, busy: () => false };

const wallRows = () => getZoneFurniture(host.zone).filter((f) => f.flags?.cell_wall).sort((a, b) => a.flags.cell_wall.cell - b.flags.cell_wall.cell);
const linesOn = (id) => [...(walls.get(id) || new Map())].map(([at, l]) => ({ ...l, place: at })).sort((a, b) => a.at - b.at);

export async function loadScratches() {
  const { rows } = await query('SELECT wall_id, place, text, player_id, handle, EXTRACT(EPOCH FROM created_at) * 1000 AS at FROM jail_scratches');
  walls.clear();
  for (const r of rows) put(r.wall_id, r.place, { text: r.text, player: r.player_id, handle: r.handle, at: Number(r.at) });
}
function put(id, place, line) { if (!walls.has(id)) walls.set(id, new Map()); walls.get(id).set(place, line); }

export function initScratches(h) {
  host = { ...host, ...h };
  loadScratches().catch((e) => console.error('[jail] the cell walls would not load:', e.message));
}

/** What somebody typed, as it goes on a wall: one line, no control or direction characters, no stacked accents. Pure. */
export const tidy = (raw) => String(raw ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\p{M}{2,}/gu, '').replace(/\s+/g, ' ').trim().replace(/^(["'“‘])(.+)(["'”’])$/u, '$2').trim();

// The wall somebody's at: the cell they're stood or sat in, by the floor (`box`) or by the bunk they're on. `out` when
// the server knows where they are and it isn't a cell. Null for a text player who's just in the room.
function wallFor(player) {
  // (`sittingOn` is a name, posture.js)
  const rows = wallRows(), w = whereIs(player.id), on = player.sittingOn && getZoneFurniture(host.zone).find((f) => f.name === player.sittingOn)?.id;
  const onBunk = on && rows.find((f) => f.flags.cell_wall.bunk === on);
  if (onBunk) return { wall: onBunk };
  if (w?.zone !== host.zone || !Array.isArray(w.at)) return null;
  const at = rows.find((f) => { const b = f.flags.cell_wall.box; return b && w.at[0] >= b[0] && w.at[0] <= b[1] && w.at[1] >= b[2] && w.at[1] <= b[3]; });
  return at ? { wall: at } : { out: true };
}

/** `scratch <words>`, and for staff `scratch wipe <cell|all> [line]`. */
export async function cmdScratch(args, raw, player) {
  if (player.current_zone !== host.zone || !wallRows().length) return { type: 'error', message: "There's nothing here to scratch." };
  if (isStaff(player) && String(args[0] || '').toLowerCase() === 'wipe') return wipe(args.slice(1));
  if (!host.inside(player.id)) return { type: 'output', message: 'You can look. The walls are for the people who are staying.' };
  if (host.busy(player)) return { type: 'output', message: 'Not from in here.' };
  const text = tidy(String(raw || '').trim().replace(/^\S+\s*/, ''));
  if (!text) return { type: 'output', message: `Scratch what? Type <b>scratch</b> and a few words, up to ${LONGEST} characters.` };
  const n = [...text].length;
  if (n > LONGEST) return { type: 'output', message: `That's ${n} characters and the zip will only do ${LONGEST} before your hand gives out.` };
  const place = wallFor(player);
  if (place?.out) return { type: 'output', message: `You're out on the walkway. Step into a cell first. ${openCells()} open.` };
  const wait = (lastAt.get(player.id) || 0) + EVERY - Date.now();
  if (wait > 0) return { type: 'output', message: `Your fingers are still sore from the last one. Give it ${Math.ceil(wait / 1000)} seconds.` };
  // a player with only words is in no cell in particular: the wall they've already been at, or the one with most room
  const rows = wallRows(), wall = place?.wall || rows.find((f) => linesOn(f.id).some((l) => l.player === player.id)) || rows.reduce((a, b) => (linesOn(b.id).length < linesOn(a.id).length ? b : a));
  const have = linesOn(wall.id), mine = have.find((l) => l.player === player.id), taken = new Set(have.map((l) => l.place));
  // your own line again if you have one, then a clear bit of wall, then over the oldest
  const at = mine ? mine.place : FREE_AT.find((p) => !taken.has(p)) ?? have[0].place;
  const over = mine ? 'mine' : taken.has(at) ? 'old' : null, was = walls.get(wall.id)?.get(at), cell = wall.flags.cell_wall.cell;
  lastAt.set(player.id, Date.now());
  put(wall.id, at, { text, player: player.id, handle: player.handle, at: Date.now() });
  try {
    await query(`INSERT INTO jail_scratches (wall_id, place, text, player_id, handle) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (wall_id, place) DO UPDATE SET text=EXCLUDED.text, player_id=EXCLUDED.player_id, handle=EXCLUDED.handle, created_at=NOW()`, [wall.id, at, text, player.id, player.handle]);
  } catch (e) {
    // nothing's on the wall that wouldn't be there tomorrow
    if (was) put(wall.id, at, was); else walls.get(wall.id)?.delete(at);
    lastAt.delete(player.id);
    console.error('[jail] a scratch would not save:', e.message);
    return { type: 'error', message: "The zip slips and doesn't leave a mark. Try again." };
  }
  emit('room.boardChanged', { zoneId: host.zone, furnitureId: wall.id });
  sendToZone(host.zone, { type: 'output', message: `<span class="text-dim">${esc(player.handle)} is scratching something into the wall of cell ${cell}.</span>` }, player.id);
  const how = over === 'mine' ? "You rub out what you put here before and go over it with your zip" : over === 'old' ? "There's no room left, so you go over the oldest one with your zip" : 'You work at the paint with the pull of your zip';
  return { type: 'output', message: `${how}. Cell ${cell}'s wall now says <i>${esc(text)}</i>. It'll be there for whoever's in next.` };
}
const openCells = () => { const c = wallRows().map((f) => f.flags.cell_wall.cell); return c.length === 1 ? `Cell ${c[0]} is` : `Cells ${c.slice(0, -1).join(', ')} and ${c.at(-1)} are`; };

async function wipe(args) {
  const which = String(args.find((a) => !/^cell$/i.test(a)) || '').toLowerCase(), rest = args.filter((a) => !/^cell$/i.test(a)).slice(1), rows = wallRows();
  const hit = which === 'all' ? rows : rows.filter((f) => String(f.flags.cell_wall.cell) === which);
  if (!hit.length) return { type: 'error', message: `Wipe which? <b>scratch wipe &lt;${rows.map((f) => f.flags.cell_wall.cell).join('|')}|all&gt; [line number]</b>. The numbers are on <b>read wall</b>.` };
  const no = rest.length ? Number(rest[0]) : null;
  if (rest.length) {
    const line = hit.length === 1 && Number.isInteger(no) ? linesOn(hit[0].id)[no - 1] : null;
    if (!line) return { type: 'error', message: 'There is no line with that number on that wall.' };
    await query('DELETE FROM jail_scratches WHERE wall_id = $1 AND place = $2', [hit[0].id, line.place]);
    walls.get(hit[0].id).delete(line.place);
  } else {
    await query('DELETE FROM jail_scratches WHERE wall_id = ANY($1)', [hit.map((f) => f.id)]);
    for (const f of hit) walls.delete(f.id);
  }
  for (const f of hit) emit('room.boardChanged', { zoneId: host.zone, furnitureId: f.id });
  return { type: 'output', message: no ? `Line ${no} is off the wall of cell ${which}.` : which === 'all' ? 'Every cell wall is painted over.' : `The wall of cell ${which} is painted over.` };
}

/** One wall in words. Staff get a number and a name against each line, to wipe it by. */
export function wallText(f, player = null) {
  const old = f.flags.cell_wall.old || [], lines = linesOn(f.id), staff = isStaff(player);
  const said = [...old.map((t) => `  ${esc(t)}`), ...lines.map((l, i) => `  ${staff ? `${i + 1}. ` : ''}${esc(l.text)}${staff ? ` <span class="text-dim">(${esc(l.handle)})</span>` : ''}`)];
  return [`[ SCRATCHED IN THE WALL OF CELL ${f.flags.cell_wall.cell} ]`, ...(said.length ? said : ['  Nothing yet.'])].join('\n');
}
const hint = (player) => (player && host.inside(player.id) && !linesOnAnyBy(player.id) ? `\n<span class="text-dim">You could ${teachVerb('scratch')} something of your own.</span>` : '');
const linesOnAnyBy = (id) => [...walls.values()].some((m) => [...m.values()].some((l) => l.player === id));

/** `read wall`: the cell you're in, one you name, or all of them. */
export function readWall(args, raw, player) {
  if (player.current_zone !== host.zone) return undefined;
  const target = args.join(' ').replace(/^(the)\s+/i, '').trim().toLowerCase(), m = target.match(/^(?:cell\s*(\d)\s*)?(?:walls?|scratch(?:es|ings?)|writing|names)(?:\s*(\d))?$/);
  if (!m) return undefined;   // fall through
  const rows = wallRows(), no = m[1] || m[2], one = no ? rows.find((f) => String(f.flags.cell_wall.cell) === no) : wallFor(player)?.wall;
  if (no && !one) return rows.length ? { type: 'output', message: `You can't make that wall out from here. ${openCells()} open.` } : undefined;
  if (!rows.length) return undefined;
  return { type: 'output', message: (one ? [one] : rows).map((f) => wallText(f, player)).join('\n') + hint(player) };
}

/** `room.boards`: what's on each wall, for the client to draw */
export function wallBoards(zoneId) {
  if (zoneId !== host.zone) return undefined;
  const out = {};
  for (const f of wallRows()) {
    const w = f.flags.cell_wall;
    out[f.id] = { scratches: { lines: [...(w.old || []).slice(0, OLD_AT.length).map((text, i) => ({ text, at: OLD_AT[i], old: true })), ...linesOn(f.id).map((l) => ({ text: l.text, at: l.place }))], ...(w.days ? { days: w.days } : {}) } };
  }
  return out;
}
export const describeWall = (f, player) => (f?.flags?.cell_wall ? wallText(f, player) + hint(player) : undefined);

// For the regression harness
export const _test = { walls, linesOn, lastAt, wallRows, FREE_AT, OLD_AT, read: readWall };
