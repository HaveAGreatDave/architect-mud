// Aerial map plugin regression suite: run by tests/regress.js (never in production).
// Checks where a player is said to be (tile, a fresh foot report, a stale one, one too far off), that a
// party member is included and a stranger isn't, and that watching and unwatching leave no row behind.
import { setLivePlayer, removeLivePlayer, getZone } from '../../server/engine/world.js';
import { emit } from '../../server/engine/events.js';
import { commands as partyCmds } from '../party/index.js';
import { _test } from './index.js';

const noop = () => {};

export default async function regress({ check, getPlayer }) {
  const me = getPlayer();
  const z = getZone(me.current_zone);
  const savedFoot = me._onFoot, savedPos = me._footPos, savedFollowing = me.following;
  const PAL = 'p_aerial_pal_test', STRANGER = 'p_aerial_stranger_test';
  const pal = { id: PAL, handle: 'Pal', current_zone: me.current_zone, following: null };
  setLivePlayer(PAL, pal);
  setLivePlayer(STRANGER, { id: STRANGER, handle: 'Stranger', current_zone: me.current_zone, following: null });
  try {
    const at = _test.positionOf(me);
    check('a player with no vehicle and no foot report is at their tile',
      !!at && at.kind === 'tile' && at.x === z.grid_x && at.y === z.grid_y, JSON.stringify(at));

    if (z.map_id === 'map_world' && z.grid_x != null) {
      me._onFoot = true;
      emit('foot.pos', { playerId: me.id, x: z.grid_x + 0.4, y: z.grid_y - 0.3, hdg: 90 });
      const f = _test.positionOf(me);
      check('a fresh foot report puts a walker between tiles',
        f?.kind === 'foot' && Math.abs(f.x - (z.grid_x + 0.4)) < 1e-9 && f.hdg === 90, JSON.stringify(f));
      emit('foot.pos', { playerId: me.id, x: z.grid_x + 0.4, y: z.grid_y - 0.3, hdg: 90, z: 60 });
      check('up on something is no higher than a jump gets you', me._footPos.z > 0 && me._footPos.z <= 1.5, String(me._footPos.z));
      emit('foot.pos', { playerId: me.id, x: z.grid_x + 0.4, y: z.grid_y - 0.3, hdg: 90 });
      emit('foot.pos', { playerId: me.id, x: z.grid_x + 40, y: z.grid_y, hdg: 0 });
      check('a foot report far from the player\'s tile is ignored',
        Math.abs(_test.positionOf(me).x - (z.grid_x + 0.4)) < 1e-9, JSON.stringify(_test.positionOf(me)));
      me._footPos.t = Date.now() - 60_000;
      check('a stale foot report falls back to the tile', _test.positionOf(me)?.kind === 'tile', JSON.stringify(_test.positionOf(me)));
      me._onFoot = false;
      me._footPos = { x: z.grid_x + 0.2, y: z.grid_y, hdg: 0, t: Date.now() };
      check('a foot report is not used once off foot', _test.positionOf(me)?.kind === 'tile', JSON.stringify(_test.positionOf(me)));
    }

    let ids = _test.peersFor(me.id).map((p) => p.id);
    check('alone, the peers are just you', ids.length === 1 && ids[0] === me.id, JSON.stringify(ids));

    partyCmds.party(['invite', 'Pal'], '', me, noop);
    partyCmds.party(['accept'], '', pal, noop);
    await new Promise((r) => setTimeout(r, 0));   // the lazy import of the party plugin
    ids = _test.peersFor(me.id).map((p) => p.id);
    check('a party member is a peer', ids.includes(PAL), JSON.stringify(ids));
    check('a stranger in the same room is not', !ids.includes(STRANGER), JSON.stringify(ids));
    check('you are marked as yourself', _test.peersFor(me.id).find((p) => p.id === me.id)?.self === true);

    emit('map.watch', { playerId: me.id, on: true });
    check('map_watch on adds a watcher', _test.watchers.has(me.id));
    emit('map.watch', { playerId: me.id, on: false });
    check('map_watch off removes it', !_test.watchers.has(me.id));
  } finally {
    try { partyCmds.party(['leave'], '', pal, noop); partyCmds.party(['leave'], '', me, noop); } catch {}
    me._onFoot = savedFoot; me._footPos = savedPos; me.following = savedFollowing;
    _test.watchers.delete(me.id);
    removeLivePlayer(PAL); removeLivePlayer(STRANGER);
  }
}
