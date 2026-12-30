import { world, bodyZoneOf } from './world.js';
import { playerFigure, lookOfPlayer } from '../../client/shared/player-figure.js';
import { token } from '../../client/shared/person-token.js';
import { npcFigure } from '../../client/shared/figure-text.js';
import { gatherHookSync } from './plugins.js';
import { DIR_OFFSET } from './directions.js';
import { loafCode } from '../../client/shared/slum-life.js';
import { bodyRest } from './dreamscape.js';
import { veiled } from './veil.js';

/**
 * STREET ACTORS — who is standing on the open world grid, right now.
 *
 * The windshield renders a real city and, until this file, nothing walking in it. This
 * publishes the population so the flight sim and the truck cab can draw a figure per person
 * on the pavement. The contract is 1:1 and deliberately so: if three NPCs are on that tile,
 * three figures are on that tile, and an empty street is drawn as an empty street. There is
 * no procedural crowd here and there must never be one — a filler figure is a person who
 * cannot be talked to, and the whole value of the layer is that everything you can see is a
 * thing you could walk up to.
 *
 * ── Indoors is ABSENCE, not a flag ────────────────────────────────────────────────────────
 * An interior is its own map (`maps.parent_zone_id` links it to the facade tile) with its own
 * interior-local grid, so an NPC inside a shop simply has no overworld coordinates and falls
 * out of the filter below with nothing written to handle it. That is the same shape the stray
 * cat's den uses, and for the same reason: a `flags.indoors` honoured here would need honouring
 * by the renderer, the window filter and the doorway transition too, and the first reader that
 * forgot it would put a shopkeeper on the pavement while they were serving behind the counter.
 *
 * It also means we never ship a count of who is inside a building — which would be a free
 * occupancy read on any premises in the city, from a truck cab, a street away. That is
 * SPECTER's job (docs/systems-surveillance.md) and it is not given away here. The renderer
 * infers the doorway beat from the vacated tile's facade neighbours instead, which is exact
 * anyway: `isEnterableFacade` auto-forwards a mover into the interior, so an NPC's last
 * standing tile is always the one BESIDE the door rather than the door itself.
 *
 * ── The token is the person's look ────────────────────────────────────────────────────────
 * `t` does two jobs. NPCs move on a 15-second tick, one whole tile per step, so a raw feed
 * teleports; the client interpolates that into a walk, and to do it it has to know the figure
 * at A last push is the figure at B this push. And it dresses them: `t` is the FNV-1a hash of
 * the id in base 36, which is the same hash the Room Stage and the TV seed a person's look
 * from (client gl/room-people.js `rand(id)`), so somebody you saw on the news walks down the
 * street in the same coat, hair and face (docs/proposals/street-people-ladder.md).
 *
 * ⚠ THAT IS A TRACKER, ON PURPOSE. Until 2026-11-12 `t` was salted per boot so a figure could
 * never be followed back to a name: a recognisable figure is a live position for every named
 * NPC, readable from the air with no camera, contact or skill check. David chose recognition
 * over that (2026-11-12). The id itself still never goes on the wire, so a name has to be
 * hashed to be found, but anyone with the content tree can.
 *
 * `s: 1` marks a woman (the close-up figure's head and build roll off it) and `g` is a settled
 * look, an NPC's `flags.figure` or a player's MORPHEX figure (client/shared/player-figure.js),
 * sent only for the few who have one, so the street costs a few bytes a figure more than before.
 */

// FNV-1a over the id, base36: room-people.js rand(id)'s seed, in client/shared/person-token.js so a room walked in
// GLASS dresses people by the same hash. Re-exported for whoever imported it from here.
export { token };

// The open-air surface grid, matching the flight sim's own coord index (plugins/flight/state.js
// buildCoordIndex): the world map only, and z=0 only. The Under shares the world grid 202 zones
// deep, and a sewer gallery is not somebody standing in the street.
function surfaceTile(zone) {
  if (!zone || zone.map_id !== 'map_world') return null;
  if ((zone.grid_z ?? 0) !== 0) return null;
  if (zone.grid_x == null || zone.grid_y == null) return null;
  return zone;
}

// One tally shared by every viewer in the tick. The list is the same for everybody — only the
// window differs — so building it per viewer would repeat the same 200-odd iterations for each
// pilot in the air. TTL is deliberately under the 1 Hz cab push and well under the 3 s flight
// push, so nobody ever sees a stale frame; it exists to collapse simultaneous viewers, not to
// slow the feed down.
const TALLY_MS = 400;
// A walker's own position counts while it's fresh and near the tile the server has them on (plugins/aerialmap's numbers).
const FOOT_FRESH_MS = 5000, FOOT_REACH = 4;

// Somebody who hangs about on the street: `flags.loafs` says so either way, else no job to go to and either the
// unemployed type or a personality (server/engine/npc-personality.js) with no work in it.
const LOAF_PERSONALITIES = new Set(['unemployed', 'vagrant', 'lowlife']);
export function loafs(npc) {
  const f = npc?.flags?.loafs;
  if (f === true || f === false) return f;
  if (npc?.npc_type === 'unemployed') return true;
  return !npc?.work_zone_id && npc?.npc_type !== 'vendor' && LOAF_PERSONALITIES.has(npc?.flags?.personality);
}
let _tally = null, _tallyAt = 0;

function tally() {
  const now = Date.now();
  if (_tally && now - _tallyAt < TALLY_MS) return _tally;
  const out = [];
  for (const npc of world.npcs.values()) {
    if (npc._aboard || npc._charterHeld) continue;   // riding something, not walking
    const z = surfaceTile(world.zones.get(npc.zone_id));
    if (!z) continue;
    // what a plugin has them doing on the tile (plugins/beach: lying on a towel, swimming), for GLASS to draw
    let b = null;
    try { b = gatherHookSync('npc.streetPose', npc)[0] || null; } catch { b = null; }
    // somebody with no job to be at: street life has them hang about, mostly against a wall with a smoke, and lying
    // about on rough ground (glass/street-life.js `loaf`)
    const l = !b && !npc._combatTargetId && loafs(npc) ? loafCode(npc) : 0;   // 1, or 2 + their habit (slum-life.js)
    out.push({ id: npc.id, t: token(npc.id), x: z.grid_x, y: z.grid_y, f: npc.sex === 'female', g: npcFigure(npc), b, l });
  }
  for (const [pid, p] of world.players) {
    // Airborne players are drawn as aircraft by the contact pass; they are not pedestrians.
    // (This is the same exemption reconcileZoneMembership makes, for the same reason.)
    if (!p || p.posture === 'flying') continue;
    // ⚠ THE BODY'S ZONE, NOT THE MIND'S. Somebody dreaming or away on a dissociative has their `current_zone` in a room
    // only they're in, and on that they dropped out of the street altogether while the text said they lay there.
    const bz = bodyZoneOf(p), z = surfaceTile(world.zones.get(bz));
    if (!z) continue;
    const rest = bodyRest(p, bz);   // on the pavement: out cold, asleep, or away in their head
    // Somebody walking GLASS on foot is where their eye is (`_footPos`, plugins/aerialmap from freelook-view.js footPos),
    // to the centimetre and facing their way, not the middle of the tile the server keeps them on. `p` marks them a
    // player so the view stands them exactly there and leaves the street's own wandering to the NPCs.
    const fp = p._onFoot ? p._footPos : null;
    // (somebody down stays where they dropped: their view has stopped saying where they are)
    const live = fp && (rest || now - fp.t < FOOT_FRESH_MS) && Math.max(Math.abs(fp.x - z.grid_x), Math.abs(fp.y - z.grid_y)) <= FOOT_REACH;
    // Somebody playing in text who has set off along the street (plugins/pacing `_transit`, docs/proposals/foot-transit.md)
    // is sent at the tile they're walking to, with `d` the ms left, so the view walks them there and they arrive as the
    // server lands the step. They're still in the tile they left until then, as far as anything else is concerned.
    const tr = !live && p._transit && p._transit.from === p.current_zone ? p._transit : null;
    const off = tr && DIR_OFFSET[tr.dir], d = off && (off[0] || off[1]) ? Math.max(0, tr.t0 + tr.dur - now) : 0;
    const x = live ? fp.x : z.grid_x + (d ? off[0] : 0), y = live ? fp.y : z.grid_y + (d ? off[1] : 0);
    out.push({ id: pid, t: token(pid), x, y, z: live && fp.z > 0 ? fp.z : 0, h: live && Number.isFinite(fp.hdg) ? fp.hdg : null, p: 1, d: d || null, ...(rest ? { b: { k: 'down', w: rest } } : {}),
      f: p.biological_sex === 'female', g: p.biological_sex ? playerFigure(lookOfPlayer(p)) : null });
  }
  _tally = out; _tallyAt = now;
  return out;
}

/**
 * Everyone standing on the surface grid within `radius` tiles of (cx, cy), as
 * `[{ t, x, y }]` in absolute tile coordinates.
 *
 * Square window to match mapWindow's, so a figure can never be outside the map the client
 * holds. `excludeId` drops the viewer — you are not a pedestrian in your own windscreen.
 *
 * Absolute coords rather than window-relative: the client recentres its map on the server's
 * paired mapX/mapY and would otherwise have to re-base every actor on every push, which is
 * exactly the kind of double bookkeeping that drifts.
 */
export function streetActors(cx, cy, radius, excludeId = null) {
  const out = [];
  for (const a of tally()) {
    if (a.id === excludeId) continue;
    if (Math.abs(a.x - cx) > radius || Math.abs(a.y - cy) > radius || veiled(a.x, a.y, cx, cy)) continue;
    const o = { t: a.t, x: a.x, y: a.y };
    if (a.f) o.s = 1;
    if (a.g) o.g = a.g;
    if (a.b) o.b = a.b;
    if (a.l) o.l = a.l;
    if (a.p) { o.p = 1; if (a.h != null) o.h = Math.round(a.h); if (a.d) o.d = a.d; if (a.z) o.z = a.z; }
    // somebody minding a spot (a street dealer's `post`) takes each viewer their own way: a stare for a stranger, a nod
    // for somebody they know. Asked per viewer, only for the few on a post.
    if (a.b && a.b.k === 'post' && excludeId) {
      let r = null;
      try { r = gatherHookSync('npc.streetRegard', { npc: world.npcs.get(a.id), viewer: world.players.get(excludeId) })[0] || null; } catch { r = null; }
      if (r) o.r = r;
    }
    out.push(o);
  }
  return out;
}

// The players on foot near (cx, cy), the same records as streetActors: what the 1 s walker push sends (plugins/freelook),
// since a player moves every second and the 15 s crowd push would have them glide a tile behind.
export function streetWalkers(cx, cy, radius, excludeId = null) {
  return streetActors(cx, cy, radius, excludeId).filter((a) => a.p);
}

// Test seam: drop the shared tally so a regress case can move an NPC and read the result back
// without waiting out TALLY_MS. Never called in production.
export function _resetActorTally() { _tally = null; _tallyAt = 0; }
