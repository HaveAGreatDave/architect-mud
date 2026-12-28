// Aerial map plugin: where you and your party are, to the metre, for the aerial minimap.
//
// The text minimap knows only tiles. Somebody walking GLASS down an alley is inside a building's tile
// and the server keeps them on the street tile they left (plugins/freelook FOOT_REACH); a truck or an
// aircraft is between tiles all the time. The aerial minimap (client/game/js/panels/minimap-aerial.js)
// draws the city from above, so it can put a dot where somebody really is. This plugin sends it the
// dots: you and the other members of your party (plugins/party), nobody else.
//
// Where a player is, best first:
//   1. a vehicle they're driving or flying, through the sync `map.position` hook (flight, trucking,
//      powerboat answer it from their own RAM, so nothing here knows what a vehicle is);
//   2. where their GLASS eye was on foot, from `foot_pos` (freelook-view.js footPos), if it's fresh;
//   3. the centre of the tile they're on.
//
// Everything is RAM: `foot_pos` is a plain WS message the route only emits (server/index.js), the
// position lives on the live player as `_footPos`, and the push goes only to clients that said their
// minimap is the aerial one (`map_watch`). The 1 s tick is idle-gated by the scheduler and returns at
// once when nobody is watching. Nothing is persisted and nothing queries.

import { getLivePlayer, getZone } from '../../server/engine/world.js';
import { sendToPlayer } from '../../server/engine/messaging.js';
import { on } from '../../server/engine/events.js';
import { schedule } from '../../server/engine/scheduler.js';
import { gatherHookSync } from '../../server/engine/plugins.js';

const FOOT_FRESH_MS = 5000;   // a walker who stopped reporting has left the view, or the connection has
const FOOT_REACH = 4;         // how far from their tile a report may be: an alley can run 3 tiles (freelook)
const FOOT_UP = 1.5;
const RESEND_MS = 5000;       // an unchanged picture is sent again this often, so a lost one heals

const watchers = new Map();   // pid -> { sig, at } of the last push

// Party membership, through the party plugin's read API. Loaded lazily, so this plugin works (you
// alone) on a build without parties, and the dependency stays one-way.
let partyView = null;
import('../party/index.js').then((m) => { partyView = m.getPartyView; }).catch(() => {});

on('foot.pos', ({ playerId, x, y, hdg, z: up }) => {
  const p = getLivePlayer(playerId);
  if (!p || !p._onFoot) return;
  x = Number(x); y = Number(y);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  const z = getZone(p.current_zone);
  if (!z || z.map_id !== 'map_world' || z.grid_x == null) return;
  if (Math.max(Math.abs(x - z.grid_x), Math.abs(y - z.grid_y)) > FOOT_REACH) return;   // not near where the server has them
  const h = Number(hdg);
  // `z`: metres up on something they've jumped onto, no higher than a jump gets anybody (foot-jump.js JUMP.perch)
  p._footPos = { x, y, hdg: Number.isFinite(h) ? h : null, z: up > 0 ? Math.min(FOOT_UP, Number(up)) : 0, t: Date.now() };
});

on('map.watch', ({ playerId, on: watching }) => {
  if (watching) { watchers.set(playerId, { sig: '', at: 0 }); push(playerId, true); }
  else watchers.delete(playerId);
});
on('player.logout', ({ id }) => { if (id) watchers.delete(id); });

// One player's position in the map's own terms: absolute tile coordinates, the map and storey it's on.
export function positionOf(p) {
  const z = getZone(p?.current_zone);
  for (const r of gatherHookSync('map.position', p)) {
    if (r && Number.isFinite(r.x) && Number.isFinite(r.y)) return { x: r.x, y: r.y, hdg: r.hdg ?? null, kind: r.kind || 'vehicle', map: r.map || 'map_world', gz: 0 };
  }
  if (!z || z.grid_x == null) return null;
  const fp = p._footPos;
  if (p._onFoot && fp && Date.now() - fp.t < FOOT_FRESH_MS && z.map_id === 'map_world') {
    return { x: fp.x, y: fp.y, hdg: fp.hdg, kind: 'foot', map: z.map_id, gz: z.grid_z || 0 };
  }
  return { x: z.grid_x, y: z.grid_y, hdg: null, kind: 'tile', map: z.map_id, gz: z.grid_z || 0 };
}

// You, then your party, each once.
export function peersFor(pid) {
  const ids = [pid];
  const view = partyView ? partyView(pid) : null;
  if (view) for (const m of view.members) if (m.id !== pid) ids.push(m.id);
  const out = [];
  for (const id of ids) {
    const p = getLivePlayer(id);
    if (!p) continue;
    const at = positionOf(p);
    if (!at) continue;
    out.push({ id, name: p.handle || null, self: id === pid, ...at,
      x: Math.round(at.x * 100) / 100, y: Math.round(at.y * 100) / 100, hdg: at.hdg == null ? null : Math.round(at.hdg) });
  }
  return out;
}

function push(pid, force = false) {
  const w = watchers.get(pid);
  if (!w) return;
  if (!getLivePlayer(pid)) { watchers.delete(pid); return; }
  const peers = peersFor(pid);
  const sig = JSON.stringify(peers);
  const now = Date.now();
  if (!force && sig === w.sig && now - w.at < RESEND_MS) return;
  w.sig = sig; w.at = now;
  sendToPlayer(pid, { type: 'map_peers', peers });
}

function tick() {
  if (!watchers.size) return;
  for (const pid of [...watchers.keys()]) push(pid);
}
schedule('1s', tick);

export const hooks = {};
export const commands = {};
export const _test = { watchers, peersFor, positionOf, push };
