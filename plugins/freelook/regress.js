// freelook plugin regression — run by tests/regress.js, never in production.
//
// What is worth asserting here is NOT that the camera draws (nothing headless can see a canvas).
// It is the three things that are silent when they are wrong: the clearance gate, where the camera
// decides to open, and whether closing leaves a row behind in the viewer set — a leak there is a
// tick pushing sky at somebody who shut the view an hour ago, and nothing anywhere would say so.
import { getAllZones, getZone, getZoneFurniture, zoneAtTile, frontDoorOf, propsOf, world } from '../../server/engine/world.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { emit } from '../../server/engine/events.js';
import { hasTag } from '../../server/engine/tags.js';
import { commands, placedTile, tileUnder, hereFor, _test } from './index.js';
import { token, streetActors, streetWalkers, _resetActorTally } from '../../server/engine/street-actors.js';

export default async function regress({ run, check, getPlayer }) {
  const { freelook } = commands;
  const me = getPlayer();

  // ── The gate ──
  // `run` drives the real dispatcher with the suite's ordinary (non-staff) player.
  let r = await run('freelook');
  check('freelook: refused without clearance', r?.type === 'error' && /clearance/i.test(r.message || ''), r?.message);

  // ── Where it opens ──
  // 0,0 is how an interior zone spells "unset" (see the ⚠ in index.js). A placed test that only
  // checks for a non-null grid_x accepts it and opens the camera in the corner of the map.
  check('freelook: 0,0 is not a placed tile',
    placedTile({ map_id: 'map_world', grid_x: 0, grid_y: 0 }) === null);
  check('freelook: a real map_world tile is',
    placedTile({ map_id: 'map_world', grid_x: 919, grid_y: 903 })?.gx === 919);
  check('freelook: another map is not', placedTile({ map_id: 'map_aircraft_leviathan', grid_x: 4, grid_y: 4 }) === null);
  check('freelook: nothing is not', placedTile(null) === null);

  // An interior room resolves to the tile its building stands on, by following world_exit_zone.
  // Derived from the live world rather than hardcoded, so a retired shop does not fail this.
  const interior = getAllZones().find((z) => z.map_id !== 'map_world' && z.flags?.world_exit_zone
    && placedTile(getZone(z.flags.world_exit_zone)));
  if (interior) {
    const at = tileUnder({ current_zone: interior.id });
    const facade = placedTile(getZone(interior.flags.world_exit_zone));
    check('freelook: indoors resolves to the building\'s own tile',
      !!at && at.gx === facade.gx && at.gy === facade.gy, `${interior.id} → ${JSON.stringify(at)}`);
  }
  check('freelook: an unplaced room with nowhere to hop answers nothing',
    tileUnder({ current_zone: '__no_such_zone__' }) === null);

  // ── Usage ──
  // One coordinate is a typo, not a tile. It must not be read as an x with a missing y.
  const staff = { ...me, role: 'admin' };
  check('freelook: one coordinate is refused', freelook(['918'], 'freelook 918', staff)?.type === 'error');
  check('freelook: a non-numeric coordinate is refused',
    freelook(['banana', '3'], 'freelook banana 3', staff)?.type === 'error');

  // ── Open, re-centre, close ──
  _test.viewers.delete(staff.id);
  const opened = freelook(['919', '903'], 'freelook 919 903', staff);
  check('freelook: staff gets a typed response', opened?.type === 'system', JSON.stringify(opened));
  check('freelook: …and is registered as a viewer', _test.viewers.get(staff.id)?.gx === 919);
  const moved = freelook(['920', '905'], 'freelook 920 905', staff);
  check('freelook: re-centring moves the window', _test.viewers.get(staff.id)?.gy === 905, JSON.stringify(moved));
  check('freelook: …and says it re-centred rather than opening again', /re-centred/i.test(moved?.message || ''), moved?.message);

  // ⚠ AND THE CAMERA ASKS FOR THIS TOO. The view re-centres its own window as the camera flies out
  // of it — every 18 tiles, which at the fast ladder is a couple of seconds — so the confirmation
  // above would become a line in the log for something nobody did. `follow` is the camera saying
  // the move is its own; the window still moves, and the sky push follows it.
  const followed = freelook(['930', '911', 'follow'], 'freelook 930 911 follow', staff);
  check('freelook: a camera-driven re-centre says nothing', followed?.type === 'noop', JSON.stringify(followed));
  check('freelook: …and still moves the window', _test.viewers.get(staff.id)?.gx === 930
    && _test.viewers.get(staff.id)?.gy === 911, JSON.stringify(_test.viewers.get(staff.id)));

  const closed = freelook(['close'], 'freelook close', staff);
  check('freelook: close is a noop response', closed?.type === 'noop', JSON.stringify(closed));
  check('freelook: …and leaves no row behind', !_test.viewers.has(staff.id));

  // Closing must work for somebody with NO clearance — a role change underneath an open view must
  // never leave a pane that cannot be shut.
  _test.viewers.set(me.id, { gx: 1, gy: 1 });
  freelook(['close'], 'freelook close', { ...me, role: 'player' });
  check('freelook: close is not behind the clearance gate', !_test.viewers.has(me.id));

  // ── The vantage ──
  // A telescope is the same camera bolted down, and the two things that are silent when they are
  // wrong here are the gate (it must NOT be the staff one — a fitting in a room you already got
  // into is not a way to look at ground you have not walked to) and what the wire carries, because
  // a leash or a bearing that arrives as a string reaches the camera as NaN: it draws nothing,
  // throws nothing, and leaves a player standing in a frozen frame.
  const { telescope } = commands;
  // ⚠ THROUGH THE REAL DISPATCHER ONCE, because everything below calls the handler directly and a
  // verb that is never registered answers exactly the same way when you do that. `telescope` is a
  // new name in a game with several hundred of them; this is the check that it reaches a player.
  const dispatched = await run('telescope');
  check('telescope: the verb is reachable from the dispatcher',
    dispatched?.type !== 'error' || !/unknown command/i.test(dispatched.message || ''), JSON.stringify(dispatched));

  const nowhere = telescope([], 'telescope', { ...me, current_zone: '__no_such_zone__' });
  check('telescope: a room with no vantage in it refuses', nowhere?.type === 'error', JSON.stringify(nowhere));
  // ⚠ AND THE REFUSAL NAMES NOTHING. A message that said which flag, fitting or room would have
  // worked turns a verb anybody may type into a detector for vantages they have not found.
  check('telescope: …without naming what would have worked',
    !/telescope|flag|furniture|deck/i.test(nowhere?.message || ''), nowhere?.message);

  // Derived from the live world rather than hardcoded, so content moving does not fail this.
  const vroom = getAllZones().find((z) => getZoneFurniture(z.id).some((f) => f.flags?.telescope));
  if (vroom) {
    const furn = _test.vantageIn(vroom.id);
    const at = tileUnder({ current_zone: vroom.id });
    check('telescope: the vantage room resolves to a world tile', !!at, `${vroom.id}`);
    const stand = _test.standBlock(furn);
    check('telescope: the stand block carries a finite leash and yaw',
      Number.isFinite(stand.leash) && stand.leash > 0 && Number.isFinite(stand.yaw), JSON.stringify(stand));
    // a vantage with neither is stood on its floor (the open adds `storey`) or taken in the room by its fitting (`fid`)
    check('telescope: …and a mount, an eye height or the fitting it is',
      !!stand.mount || Number.isFinite(stand.eye) || stand.fid === furn.id, JSON.stringify(stand));

    _test.viewers.delete(me.id);
    // The ordinary suite player, with no role at all — that is the point of this check.
    const opened = telescope([], 'telescope', { ...me, role: 'player', current_zone: vroom.id });
    check('telescope: an ordinary player may use one', opened?.type === 'system', JSON.stringify(opened));
    check('telescope: …and is registered as a viewer, so the sky follows',
      _test.viewers.get(me.id)?.gx === at.gx, JSON.stringify(_test.viewers.get(me.id)));
    const shut = telescope(['close'], 'telescope close', { ...me, role: 'player', current_zone: vroom.id });
    check('telescope: close is a noop response', shut?.type === 'noop', JSON.stringify(shut));
    check('telescope: …and leaves no row behind', !_test.viewers.has(me.id));
    // ⚠ CLOSING MUST WORK FROM ANYWHERE. The client's ✕ fires this verb, and by then the player may
    // have been moved out of the room by anything at all — a pane you cannot shut because you are
    // no longer standing at the thing you opened it with is a pane nobody can get out of.
    _test.viewers.set(me.id, { gx: 1, gy: 1 });
    telescope(['close'], 'telescope close', { ...me, current_zone: '__no_such_zone__' });
    check('telescope: …from a room with no vantage in it', !_test.viewers.has(me.id));
    // the client took it in the room it's walking (freelook-view.js owScope): the row goes, and nothing is sent
    _test.viewers.set(me.id, { gx: 1, gy: 1 });
    const rel = telescope(['release'], 'telescope release', { ...me, current_zone: vroom.id });
    check('telescope: release drops the viewer row quietly', rel?.type === 'noop' && !_test.viewers.has(me.id), JSON.stringify(rel));
  }

  // A malformed authored flag must not reach the wire. `telescope: true` is the likeliest way for
  // somebody to write one, and a bare boolean has no mount, no leash and no bearing in it.
  const bare = _test.standBlock({ name: 'spyglass', flags: { telescope: true } });
  check('telescope: a bare flag still yields a finite leash', Number.isFinite(bare.leash) && bare.leash > 0, JSON.stringify(bare));
  const junk = _test.standBlock({ name: 'spyglass', flags: { telescope: { leash: 'far', yaw: 'north', mount: 7 } } });
  check('telescope: a string leash does not reach the camera as NaN',
    Number.isFinite(junk.leash) && Number.isFinite(junk.yaw), JSON.stringify(junk));
  check('telescope: …and an unreasonable one is bounded',
    _test.standBlock({ name: 'x', flags: { telescope: { leash: 900 } } }).leash <= 4);

  // ── What the camera is sent beside the window ──
  // The free camera was the one GLASS view with nothing moving in it: no aircraft, no boats, no
  // trucks. It now gets the cockpit's far view and the world's contacts; an absent key is what would
  // say so, and nothing on the screen would.
  const pay = _test.viewPayload(919, 903);
  check('freelook: the open carries a contact list', Array.isArray(pay.contacts), JSON.stringify(Object.keys(pay)));
  check('freelook: …and the region list the colour grade reads', Array.isArray(pay.regions) && pay.regions.length > 0);
  check('freelook: …and the highway past the window, null or not, but present', 'roads' in pay);

  // ── On foot: the server follows the view ──
  // An alley: a street tile, a building's tile east of it, and open ground past that. The view doesn't report the
  // building's tile (nobody stands on a facade), so the step out the far side is two tiles from where the server has you.
  {
    const p = getPlayer(), sent = [], was = getBroadcast(), saved = p.current_zone;
    const at = (x, y) => zoneAtTile('map_world', x, y);
    const isBld = (z) => !!(z?.flags?.is_building || z?.flags?.building_type || (z && hasTag(z, 'facade')));
    const open = (z) => !!z && !isBld(z) && z.flags?.terrain !== 'water' && z.flags?.district !== 'water' && propsOf(z.id).passable !== false && !z.flags?.checkpoint_cfg;
    const A = getAllZones().find((z) => z.map_id === 'map_world' && z.grid_x > 0 && open(z)
      && isBld(at(z.grid_x + 1, z.grid_y)) && open(at(z.grid_x + 2, z.grid_y)));
    check('footstep: the world has an alley to walk through', !!A);
    if (A) {
      const B = at(A.grid_x + 2, A.grid_y), far = at(A.grid_x + 4, A.grid_y);
      const bld2 = [[2, -1], [2, 1], [0, 2], [0, -2], [-2, 0]].map(([dx, dy]) => at(A.grid_x + dx, A.grid_y + dy)).find(isBld);
      const put = (id) => { world.zones.get(p.current_zone)?.players.delete(p.id); p.current_zone = id; world.zones.get(id)?.players.add(p.id); };
      const steps = () => sent.filter((m) => m.type === 'freelook_step');
      setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
      _test.viewers.set(p.id, { gx: A.grid_x, gy: A.grid_y, foot: true });
      try {
        put(A.id);
        await commands.footstep([String(A.grid_x), String(A.grid_y)], '', p);
        check('footstep: one onto the tile you\'re on is answered, so the view stops asking', steps().length === 1 && !steps()[0].refused && steps()[0].gx === A.grid_x && p.current_zone === A.id, JSON.stringify(steps()));
        if (far) {
          sent.length = 0;
          await commands.footstep([String(far.grid_x), String(far.grid_y)], '', p);
          check('footstep: four tiles off is refused', steps()[0]?.refused && p.current_zone === A.id, JSON.stringify(steps()));
        }
        if (bld2) {
          sent.length = 0;
          await commands.footstep([String(bld2.grid_x), String(bld2.grid_y)], '', p);
          check('footstep: a building two tiles off is refused, never walked into', steps()[0]?.refused && p.current_zone === A.id, JSON.stringify(steps()));
        }
        sent.length = 0;
        await commands.footstep([String(B.grid_x), String(B.grid_y)], '', p);
        check('footstep: out the far side of an alley lands on the street there', p.current_zone === B.id && steps().some((m) => !m.refused && !m.moved && m.gx === B.grid_x), `${A.id} → ${p.current_zone} ${JSON.stringify(steps())}`);
        sent.length = 0;
        emit('zone.entered', { actor: p, zone: p.current_zone, from: A.id, opts: {} });
        check('footstep: a move the view didn\'t make (typed, the minimap, GPS) is sent as moved, so the view follows', steps()[0]?.moved === true, JSON.stringify(steps()));
        // ⚠ the rooms behind a door come with the step that brings you near it, not only with a new window: the window's
        // middle is ten tiles off here, as after a walk up the street (the slab in the Solenne's doorway, 2026-12-16)
        const front = at(920, 908);
        if (front) {
          const rooms = () => sent.filter((m) => m.type === 'freelook_interiors').flatMap((m) => m.interiors).filter((b) => b.tile.x === 919 && b.tile.y === 908);
          _test.viewers.set(p.id, { gx: 910, gy: 908, foot: true }); put(front.id); sent.length = 0;
          emit('zone.entered', { actor: p, zone: front.id, from: A.id, opts: { footTo: front.id } });
          check('footstep: the Meridian\'s rooms come as you walk up to it, with no new window', rooms().length === 1 && rooms()[0].rooms.length > 0, JSON.stringify(sent.map((m) => m.type)));
          sent.length = 0;
          emit('zone.entered', { actor: p, zone: front.id, from: A.id, opts: { footTo: front.id } });
          check('footstep: …and only once', rooms().length === 0);
        }
        // a reconnect dropped the viewer row while the street view stayed open: the next step is taken up, not ignored
        _test.viewers.delete(p.id); put(A.id); sent.length = 0;
        await commands.footstep([String(A.grid_x), String(A.grid_y)], '', p);
        check('footstep: a view the server forgot is taken up again and answered', _test.viewers.get(p.id)?.foot === true && steps().length === 1, JSON.stringify(steps()));
      } finally {
        setBroadcast(was); _test.viewers.delete(p.id); put(saved);
      }
    }
  }

  // ── Who's here, by name ──
  // The street view on foot names only the people on your own tile (hereFor), the ones `look` already lists, so a
  // figure further off stays nameless. Read off the live world: an NPC standing on a street tile.
  const npcOut = [...world.npcs.values()].find((n) => n.name && !n._aboard && placedTile(getZone(n.zone_id)) && (getZone(n.zone_id).grid_z ?? 0) === 0);
  if (npcOut) {
    const here = hereFor({ id: '__here_probe', current_zone: npcOut.zone_id });
    const mine = here.find((q) => q.t === token(npcOut.id));
    check('here: an NPC on your tile is named, by street token', mine?.n === npcOut.name && mine?.npc === 1, JSON.stringify(mine));
    check('here: …and carries no id', here.every((q) => Object.keys(q).every((k) => k === 't' || k === 'n' || k === 'npc') && q.t !== npcOut.id), JSON.stringify(here[0]));
    const other = [...world.npcs.values()].find((n) => n.zone_id !== npcOut.zone_id && placedTile(getZone(n.zone_id)));
    if (other) check('here: somebody on another tile is not', !here.some((q) => q.t === token(other.id)), other.id);
  }
  check('here: indoors, nobody on the street is named', !interior || hereFor({ id: '__here_probe', current_zone: interior.id }).length === 0);

  // A trading shop's door row is open all day; its leaves on the street still stand shut until somebody opens it.
  const lobby = getZone('zone_residential_lobby'), front = lobby && [...world.zones.values()].find((z) => frontDoorOf(z)?.target_zone === lobby.id);
  if (front) {
    const fd = frontDoorOf(front), was = { is_open: fd.is_open, lock_state: fd.lock_state, _openForTrade: fd._openForTrade };
    const held = () => !!_test.doorsWithLocks([{ fid: front.id }], getPlayer())[0].held;
    Object.assign(fd, { is_open: 1, lock_state: 'unlocked', _openForTrade: true });
    check('street doors: a door open only for trade is drawn shut', !held());
    fd._openForTrade = false;
    check('street doors: a door opened by hand stands open', held());
    Object.assign(fd, was);
  } else check('street doors: the Embassy has a front door to test', false, 'none found');

  // ── The Under ──
  // GLASS draws nothing below the street, so `freelook under` ships the tile graph instead. An
  // empty list would open a black pane with nothing on it.
  const under = _test.underTiles();
  check('freelook under: the sewer layer has tiles', under.length > 0, String(under.length));
  check('freelook under: …each with coordinates and an exit string',
    under.every((t) => Number.isFinite(t.x) && Number.isFinite(t.y) && typeof t.e === 'string'));
  // The Long Watch's base hangs off the Watch Threshold's east exit. It comes along as an annex,
  // and that exit must not ALSO read as a sewer tunnel to the Drain Sump that shares the next square.
  const annexes = _test.underAnnexes();
  const lw = annexes.find((x) => x.rooms.some((r) => r.id === 'zone_lw_entry'));
  check('freelook under: the Long Watch base comes as an annex', !!lw, JSON.stringify(annexes.map((x) => x.map)));
  const thresh = under.find((t) => t.id === 'zone_under_watchthresh');
  if (thresh) check('freelook under: …and its door is not a sewer tunnel', !thresh.e.includes('E'), thresh.e);

  // ── Other players on foot ──
  // A walker is drawn where their eye is (`_footPos`), not the middle of their tile, and the 1 s walker feed carries
  // them; the viewer never sees themselves.
  const street = getAllZones().find((z) => z.map_id === 'map_world' && (z.grid_z ?? 0) === 0 && Number.isFinite(z.grid_x) && z.grid_x > 0);
  if (street) {
    const other = { id: 'regress_walker_other', handle: 'Other', current_zone: street.id, _onFoot: true, biological_sex: 'female',
      _footPos: { x: street.grid_x + 0.31, y: street.grid_y - 0.2, hdg: 90, t: Date.now() } };
    world.players.set(other.id, other);
    try {
      _resetActorTally();
      const a = streetWalkers(street.grid_x, street.grid_y, 3, me.id).find((q) => q.t === token(other.id));
      check('walkers: a player on foot is sent where they stand', a && a.p === 1 && Math.abs(a.x - (street.grid_x + 0.31)) < 1e-6 && a.h === 90, JSON.stringify(a));
      check('walkers: the viewer is left out', !streetWalkers(street.grid_x, street.grid_y, 3, other.id).some((q) => q.t === token(other.id)));
      other._footPos.t = Date.now() - 60_000;
      _resetActorTally();
      const stale = streetActors(street.grid_x, street.grid_y, 3).find((q) => q.t === token(other.id));
      check('walkers: a stale position falls back to the tile', stale && stale.x === street.grid_x && stale.h === undefined, JSON.stringify(stale));
    } finally { world.players.delete(other.id); _resetActorTally(); }
  }
}
