// Jail plugin regression suite — run by tests/regress.js (never loaded in production).
import { query } from '../../server/models/db.js';
import { world, getZone, getDoorById, getZoneFurniture } from '../../server/engine/world.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { playerAttackNpc } from '../../server/engine/combat.js';
import { getLockTagPublic } from '../../server/engine/commands/doors.js';
import { emit } from '../../server/engine/events.js';
import { _test } from './index.js';
import { CYCLE, ARRIVAL_TUNE, LINES, when, vatFree, _test as arrival } from './arrival.js';
import { setFlag, evalCondition } from '../../server/engine/flags.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { recomputeEquipped } from '../../server/engine/commands/inventory.js';
import { firstName } from '../../server/engine/npc-banter.js';
import { stainZone } from '../../server/engine/bodily.js';
import { filthCount } from '../../server/engine/zone-filth.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { tidy, loadScratches, MOST, LONGEST, _test as walls } from './scratches.js';
import { grateOff, grateState, grateActs, describeDrain, washZone, GRATE_TUNE, _test as grate } from './grate.js';
import { runActivityTick } from '../../server/engine/activity-tick.js';
import { addPlayerToZone, removePlayerFromZone } from '../../server/engine/world.js';
import { lockUp, seatRegulars, roll, slateBoard, LOCKUP_TUNE, couldBeHeld, actFor, npcStage, pieceState, describeCells, hushTill, _test as cells } from './lockup.js';

export default async function regress({ run, check, getPlayer }) {
  // ── Conceal verbs route + fail safe ───────────────────────────────────────
  const cn = await run('conceal');
  check('conceal with nothing illicit errors cleanly', cn?.type === 'error', cn?.type);
  const cr = await run('concealresolve deadbeef');
  check('concealresolve with a stale nonce no-ops', cr?.type === 'noop', cr?.type);

  // ── Contraband classification (pure) ──────────────────────────────────────
  check('weapon is contraband', _test.isContraband('item_x', { weapon: {} }) === true);
  check('drug is contraband', _test.isContraband('item_x', { drug: {} }) === true);
  check('hack deck is contraband', _test.isContraband('item_x', { hack_device: {} }) === true);
  check("plain clothing isn't contraband", _test.isContraband('item_basic_shirt', {}) === false);

  // ── Clean death does not jail ─────────────────────────────────────────────
  // A player with no wanted flag must fall through to the normal clone-vat respawn
  // (the hook returns undefined), and must NOT get a jail_prisoners row.
  const p = getPlayer();
  await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]).catch(() => {});
  const clean = await _test.onRespawnZone({ id: p.id, handle: p.handle }, null);
  check("unwanted death doesn't divert respawn", clean === undefined, JSON.stringify(clean)?.slice(0, 80));
  const row = await query('SELECT 1 FROM jail_prisoners WHERE player_id=$1', [p.id]).catch(() => ({ rows: [] }));
  check('unwanted death creates no prisoner row', row.rows.length === 0);

  // ── Confiscate → restore round-trip ───────────────────────────────────────
  // Needs one real weapon item and one real non-contraband item to exist.
  const wpn = (await query(`SELECT id FROM items WHERE jsonb_exists(tags,'weapon') LIMIT 1`).catch(() => ({ rows: [] }))).rows[0]?.id;
  const misc = (await query(
    `SELECT id FROM items WHERE NOT jsonb_exists(tags,'weapon') AND NOT jsonb_exists(tags,'drug') AND NOT jsonb_exists(tags,'hack_device') LIMIT 1`
  ).catch(() => ({ rows: [] }))).rows[0]?.id;

  if (wpn && misc) {
    const tid = `jailtest_${p.id}`;
    await query('DELETE FROM player_inventory WHERE player_id=$1', [tid]).catch(() => {});
    await query(`INSERT INTO player_inventory (id,player_id,item_id,quantity) VALUES ($1,$2,$3,1)`, [`${tid}_w`, tid, wpn]);
    await query(`INSERT INTO player_inventory (id,player_id,item_id,quantity) VALUES ($1,$2,$3,1)`, [`${tid}_m`, tid, misc]);

    const held = await _test.confiscate(tid, 'JailTest');
    check('confiscate holds the legal item', held.some(h => h.item_id === misc), JSON.stringify(held)?.slice(0, 120));
    check('confiscate takes the weapon (not held)', !held.some(h => h.item_id === wpn));
    const emptied = await query('SELECT 1 FROM player_inventory WHERE player_id=$1', [tid]);
    check('confiscate empties the inventory', emptied.rows.length === 0);
    const ev = await query('SELECT 1 FROM police_evidence WHERE source_handle=$1 AND item_id=$2', ['JailTest', wpn]);
    check('weapon lands in the evidence locker', ev.rows.length > 0);

    await _test.restoreHeld(tid, held);
    const restored = await query('SELECT item_id FROM player_inventory WHERE player_id=$1', [tid]);
    check('restore returns the legal item', restored.rows.some(r => r.item_id === misc));
    check("restore doesn't return the weapon", !restored.rows.some(r => r.item_id === wpn));

    // The garb is a souvenir: released prisoners keep the jumpsuit, and it comes
    // off the torso on the way out so it can't fight the restored clothes for the slot.
    const garb = 'item_prison_jumpsuit';
    if ((await query('SELECT 1 FROM items WHERE id=$1', [garb])).rows.length) {
      const tid3 = `jailtest3_${p.id}`;
      await query('DELETE FROM player_inventory WHERE player_id=$1', [tid3]).catch(() => {});
      await query(
        `INSERT INTO player_inventory (id,player_id,item_id,quantity,is_equipped,slot,layer) VALUES ($1,$2,$3,1,1,'torso',2)`,
        [`${tid3}_g`, tid3, garb]
      );
      await _test.restoreHeld(tid3, [{ item_id: misc, quantity: 1 }]);
      const after = await query('SELECT item_id, is_equipped, slot FROM player_inventory WHERE player_id=$1', [tid3]);
      const kept = after.rows.find(r => r.item_id === garb);
      check('released prisoner keeps the jumpsuit', !!kept, JSON.stringify(after.rows)?.slice(0, 120));
      check("…unequipped, so it doesn't clash with restored clothes", !!kept && !kept.is_equipped && !kept.slot);
      check('…and their own things come back with it', after.rows.some(r => r.item_id === misc));
      await query('DELETE FROM player_inventory WHERE player_id=$1', [tid3]).catch(() => {});
    }

    // A sealed climate crate survives the search — packaged contraband is kept on
    // the player (not bagged, not deleted).
    const tid2 = `jailtest2_${p.id}`;
    await query('DELETE FROM player_inventory WHERE player_id=$1', [tid2]).catch(() => {});
    await query(`INSERT INTO player_inventory (id,player_id,item_id,quantity,custom_data) VALUES ($1,$2,$3,1,$4)`, [`${tid2}_p`, tid2, wpn, JSON.stringify({ packaged: true })]);
    const held2 = await _test.confiscate(tid2, 'JailTest');
    check("sealed crate isn't bagged as evidence", !held2.some(h => h.item_id === wpn));
    const kept = await query('SELECT 1 FROM player_inventory WHERE player_id=$1', [tid2]);
    check('sealed crate survives confiscation', kept.rows.length === 1, kept.rows.length);
    await query('DELETE FROM player_inventory WHERE player_id=$1', [tid2]).catch(() => {});

    // cleanup
    await query('DELETE FROM player_inventory WHERE player_id=$1', [tid]).catch(() => {});
    await query(`DELETE FROM police_evidence WHERE source_handle='JailTest'`).catch(() => {});
  } else {
    check('confiscate round-trip (skipped — no sample items)', true);
  }

  // ── Cell block membership (what counts as a jailbreak) ────────────────────
  // A prisoner may walk to the wash block and the exercise room; anywhere else is
  // an escape. Membership is authored as zones.flags.cell_block, so this doubles
  // as proof that the two rooms actually carry the flag in content.
  check('the cell itself is in the block', _test.inCellBlock(_test.CELL_ZONE) === true);
  check('Holding is in the block', _test.inCellBlock(_test.HOLDING_ZONE) === true);
  check('the wash block is in the block', _test.inCellBlock('zone_mq_precinct_showers') === true);
  check('the exercise room is in the block', _test.inCellBlock('zone_mq_precinct_gym') === true);
  check('the lobby is NOT in the block', _test.inCellBlock(_test.RELEASE_ZONE) === false);
  check('an unknown zone is NOT in the block', _test.inCellBlock('zone_nowhere') === false);

  // ── The cell door: a lock gated by your record, not a key ─────────────────
  // The door stays engaged permanently; what changes is whether it recognises
  // YOU. Clean (no stars, no open sentence) walks through; wanted or mid-stretch
  // does not. The bug the lock itself guards: it once shipped unlocked, so a
  // prisoner walked `up` and the only consequence was a jailbreak log.
  const cellDoor = getDoorById(_test.CELL_DOOR);
  check('the cell door exists', !!cellDoor, _test.CELL_DOOR);
  if (cellDoor) {
    const lockTag = getLockTagPublic(cellDoor);
    check('the cell door carries a lock', !!lockTag, JSON.stringify(cellDoor.tags)?.slice(0, 80));
    check('the cell lock is a detention lock', lockTag?.type === 'lock:detentionlock', lockTag?.type);
    check('the cell lock is unhackable (police-only)', lockTag?.canHack === false, lockTag?.canHack);
    await _test.secureCellDoor();
    check('booking engages the lock', cellDoor.lock_state === 'locked' && !cellDoor.is_open, `${cellDoor.lock_state}/${cellDoor.is_open}`);

    // Clean player passes; a wanted one and a serving prisoner do not.
    await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]).catch(() => {});
    check('a clean record opens the detention lock', (await _test.detentionAuth(lockTag, cellDoor, p)) === true);
    await query(
      `INSERT INTO jail_prisoners (player_id, cell_zone, release_zone, release_at, stars, held_items, held_credits, fine, charge)
       VALUES ($1,$2,$3, NOW() + interval '1 hour', 1, '[]'::jsonb, 0, 0, 'regress')
       ON CONFLICT (player_id) DO UPDATE SET release_at = NOW() + interval '1 hour'`,
      [p.id, _test.CELL_ZONE, _test.RELEASE_ZONE]
    ).catch(() => {});
    check('a serving sentence keeps the detention lock shut', (await _test.detentionAuth(lockTag, cellDoor, p)) === false);
    await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]).catch(() => {});
    check('the lock has no opinion about a null player', (await _test.detentionAuth(lockTag, cellDoor, null)) === false);
  }

  await arrivals(run, check, p);

  // ── The locked cells (lockup.js) ──────────────────────────────────────────
  // The cells are content, so this is also the check that every id and spot the flag names is really in the room.
  const L = getZone(_test.CELL_ZONE)?.flags?.lockup, here = getZoneFurniture(_test.CELL_ZONE) || [];
  check('the block has locked cells', Array.isArray(L?.cells) && L.cells.length > 0 && Array.isArray(L.way) && !!getZone(L.from), JSON.stringify(L)?.slice(0, 120));
  for (const c of L?.cells || []) {
    check(`cell ${c.cell}: its door and its bunk are in the room`, [c.door, c.bunk].every((id) => here.some((f) => f.id === id)), `${c.door} ${c.bunk}`);
    check(`cell ${c.cell}: every spot is a place on the floor`, ['out', 'post', 'in', 'bars', 'front', 'face'].every((k) => Array.isArray(c[k]) && c[k].length === 2 && c[k].every(Number.isFinite)));
  }
  const quests = await cells.questNpcs();
  const could = [...world.npcs.values()].filter((n) => couldBeHeld(n, quests));
  check('there are plenty of people who could be picked up', could.length >= 20, could.length);
  check('none of them is police, has a job, or is in a quest', could.every((n) => !n.flags?.police && !n.work_zone_id && !quests.has(n.id)));
  const [one, two] = could.filter((n) => cells.freeNow(n));
  await regulars(run, check, p, L);
  if (one && two && L) {
    // (whoever the suite's own clock already put in there goes home first, and the regulars are out of it: they'd be
    // back on the next look)
    for (const id of [...cells.held.keys()]) cells.letGo(id);
    const was = one.zone_id, n1 = lockUp(one, { reason: 'fighting' });
    check('somebody is put in a cell', n1 != null && one.zone_id === _test.CELL_ZONE && one._heldBy === 'jail', `${n1} ${one.zone_id}`);
    check('the same person is not put in twice', lockUp(one) === null);
    const st = npcStage(one, _test.CELL_ZONE);
    check('the room is told where they are', !!st && (!!st.on || Array.isArray(st.at)), JSON.stringify(st));
    check('and nowhere else is', npcStage(one, was) === undefined && npcStage(two, _test.CELL_ZONE) === undefined);
    check('the room text says who is in and what for', describeCells(getZone(_test.CELL_ZONE)).includes(`${one.name}, in for fighting`));
    check('no door is left standing back', pieceState(_test.CELL_ZONE) === undefined);
    const hit = await playerAttackNpc({ id: 'jail_regress_nobody', current_zone: _test.CELL_ZONE }, one.id, null);
    check('nobody can hit them through the bars', hit?.success === false && /bars/.test(hit.message || ''), hit?.message);
    const byPatrol = await dispatchAction({ type: 'LOCK_UP_NPC', params: { npcId: two.id } });
    check('a patrol can put somebody in', byPatrol?.ok === true && two.zone_id === _test.CELL_ZONE, JSON.stringify(byPatrol));
    // two to a cell: never one lying where the other sits, never both at the bars
    cells.held.get(two.id).cell = cells.held.get(one.id).cell;
    let clash = 0;
    for (let i = 0; i < 400; i++) {
      const pair = [one, two].map((n) => { const h = cells.held.get(n.id); return (h.act = actFor(n.id, i % 2 === 0)); });
      if ((pair[0] === 'lie' && pair[1] === 'sit') || (pair[0] === 'bars' && pair[1] === 'bars')) clash++;
    }
    check('two in a cell never want the same place', clash === 0, clash);
    cells.letGo(two.id);
    // while a new prisoner's own arrival is on, nobody else is walked in over the top of it: they wait next door
    const seat = 'jail_regress_watcher';
    getZone(_test.CELL_ZONE).players.add(seat); world.players.set(seat, { id: seat, handle: 'Watcher', current_zone: _test.CELL_ZONE });
    hushTill(Date.now() + 60_000);
    const n3 = lockUp(two, { reason: 'fighting' });
    check('somebody hauled in during an arrival waits in Holding', n3 != null && two.zone_id === L.from && two._heldBy === 'jail' && !describeCells(getZone(_test.CELL_ZONE)).includes(two.name), `${n3} ${two.zone_id}`);
    cells.letGo(two.id);
    check('and goes home from there if they are let go', two.zone_id !== L.from && !two._heldBy, two.zone_id);
    cells.hush = 0;
    world.players.delete(seat); getZone(_test.CELL_ZONE).players.delete(seat);
    cells.release(one.id);
    check('let out, they go home and can be hit again', one.zone_id !== _test.CELL_ZONE && !one._heldBy && !one._noAttack, `${one.zone_id} ${one._heldBy}`);
    check('the cells are empty again', cells.held.size === 0 && /Nobody/.test(describeCells(getZone(_test.CELL_ZONE))));
    seatRegulars();
  }
  await workedOff(run, check, p);
  await scratching(run, check, p);
  await throughTheDrain(run, check, p);

  // ── Sentence readout ──────────────────────────────────────────────────────
  // A free player asking gets a clean answer, not a crash or an empty record.
  await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]).catch(() => {});
  const st = await run('sentence');
  check('sentence outside jail answers cleanly', st?.type === 'output' && /not doing time/i.test(st.message || ''), st?.type);

  // ── The roster is RAM, and the minute tick reads nothing else ─────────────
  // The HUD countdown comes from the roster, and a wipe outside the plugin
  // (reincarnate, purge) reaches it through player.wiped.
  const rid = `jailroster_${p.id}`;
  _test.markImprisoned(rid, Date.now() + 60 * 60_000, 2);
  check('booking puts the prisoner on the roster', _test.roster.get(rid)?.stars === 2, JSON.stringify(_test.roster.get(rid)));
  let pushed = null;
  try { pushed = _test.pushCountdowns(); } catch (e) { pushed = e.message; }
  check('the countdown runs off the roster without throwing', Array.isArray(pushed), pushed);
  emit('player.wiped', { playerIds: [rid] });
  check('player.wiped drops the prisoner from the roster', !_test.roster.has(rid));

  // ── The evidence purge skips until something is old enough ────────────────
  const savedClock = _test.oldestEvidenceAt;
  _test.oldestEvidenceAt = null;
  check('an empty locker skips the purge', _test.evidencePurgeDue() === false);
  _test.oldestEvidenceAt = Date.now();
  check('fresh evidence skips the purge', _test.evidencePurgeDue() === false);
  _test.oldestEvidenceAt = 0;
  check('old evidence runs the purge', _test.evidencePurgeDue() === true);
  _test.oldestEvidenceAt = undefined;
  check('an unknown clock runs the purge', _test.evidencePurgeDue() === true);
  _test.oldestEvidenceAt = savedClock;

  // unseal with nothing sealed must fail cleanly.
  const us = await run('unseal');
  check('unseal with nothing sealed errors cleanly', us?.type === 'error', us?.type);
}

// Scratching a line in a cell wall (scratches.js): who may, what's kept, where it goes, and staff taking it off.
async function scratching(run, check, p) {
  const Z = _test.CELL_ZONE, rows = walls.wallRows(), zone = p.current_zone, role = p.role, sat = p.sittingOn, was = getBroadcast(), sent = [];
  check('each open cell has a wall to scratch, with its floor, its bunk and something on it already', rows.length === 3 && rows.every((f) => { const w = f.flags.cell_wall; return w.box?.length === 4 && getZoneFurniture(Z).some((b) => b.id === w.bunk) && w.old?.length <= walls.OLD_AT.length; }), JSON.stringify(rows.map((f) => f.flags.cell_wall)));
  check('the places on a wall are twelve different ones', new Set([...walls.FREE_AT, ...walls.OLD_AT, 8]).size === 12 && walls.FREE_AT.length === MOST);
  check('what goes up is one line with nothing odd in it', tidy('  "it\u202E was\n\tme" ') === 'it was me' && tidy('a\u0301\u0301\u0301\u0301b').length <= 3 && tidy('') === '', JSON.stringify(tidy('  "it\u202E was\n\tme" ')));
  const ids = rows.map((f) => f.id), kept = (await query('SELECT * FROM jail_scratches WHERE wall_id = ANY($1)', [ids])).rows, again = () => walls.lastAt.delete(p.id), on = (f) => walls.linesOn(f.id);
  const board = (f) => Object.assign({}, ...gatherHookSync('room.boards', Z))[f.id]?.scratches;
  try {
    await query('DELETE FROM jail_scratches WHERE wall_id = ANY($1)', [ids]); walls.walls.clear();
    setBroadcast((z, msg, ex, to) => { sent.push([z, msg, ex]); return was?.(z, msg, ex, to); });
    p.role = 'player'; p.sittingOn = null;
    check('there is nothing to scratch anywhere else', p.current_zone !== Z && (await run('scratch hello'))?.type === 'error');
    p.current_zone = Z;
    await run('scratch hello');
    check('somebody who is only visiting cannot', rows.every((f) => !on(f).length));
    _test.markImprisoned(p.id, Date.now() + 600_000, 2, { handle: p.handle, charge: 'Assault' });
    p.role = 'guest';
    check('nor can a guest', /register/i.test((await run('scratch hello'))?.message || '') && rows.every((f) => !on(f).length));
    p.role = 'player';
    check('bare, it asks for the words', /Scratch what/.test((await run('scratch'))?.message || ''));
    check('forty characters and no more', /41 characters/.test((await run(`scratch ${'x'.repeat(LONGEST + 1)}`))?.message || '') && rows.every((f) => !on(f).length));
    // on cell 5's bunk, so on cell 5's wall
    const five = rows.find((f) => f.flags.cell_wall.cell === 5), six = rows.find((f) => f.flags.cell_wall.cell === 6);
    p.sittingOn = getZoneFurniture(Z).find((f) => f.id === five.flags.cell_wall.bunk).name;
    const said = await run('scratch Tolly <b>was</b> here');
    check('it goes on the wall of the cell you are in, as typed', on(five).length === 1 && on(five)[0].text === 'Tolly <b>was</b> here', JSON.stringify(on(five)));
    check('and is escaped wherever it is printed', !/<b>was/.test(said.message) && /&lt;b&gt;was/.test(said.message) && /&lt;b&gt;was/.test((await run('read wall'))?.message || ''), said?.message);
    check('the room hears you at it, and not what you put', sent.some(([z, m, ex]) => z === Z && ex === p.id && /scratching something/.test(m.message || '') && !/Tolly/.test(m.message.replace(p.handle, ''))));
    check('the picture is sent it, with what was there before', board(five)?.lines.some((l) => l.text === 'Tolly <b>was</b> here' && walls.FREE_AT.includes(l.at)) && board(five).lines.filter((l) => l.old).length === five.flags.cell_wall.old.length);
    check('it is in the table', (await query('SELECT text FROM jail_scratches WHERE wall_id=$1 AND player_id=$2', [five.id, p.id])).rows[0]?.text === 'Tolly <b>was</b> here');
    check('not again straight away', /sore/.test((await run('scratch and again'))?.message || '') && on(five)[0].text === 'Tolly <b>was</b> here');
    again(); await run('scratch second thoughts');
    check('your second one goes over your first', on(five).length === 1 && on(five)[0].text === 'second thoughts');
    // a wall with no room left: the oldest goes
    walls.walls.set(six.id, new Map(walls.FREE_AT.map((at, i) => [at, { text: `line ${i}`, player: `other${i}`, handle: 'X', at: 1000 + (i === 3 ? 0 : i + 1) }])));
    p.sittingOn = getZoneFurniture(Z).find((f) => f.id === six.flags.cell_wall.bunk).name; again();
    await run('scratch room for one more');
    check('on a full wall the oldest line goes', on(six).length === MOST && !on(six).some((l) => l.text === 'line 3') && on(six).some((l) => l.text === 'room for one more') && on(six).find((l) => l.player === p.id).place === walls.FREE_AT[3], JSON.stringify(on(six).map((l) => l.text)));
    // with only the words, no cell in particular: the one they've used
    p.sittingOn = null;
    check('read wall gives all three to somebody in no cell', [4, 5, 6].every((n) => (r => r.includes(`CELL ${n} ]`))((walls.read([ 'wall' ], '', p))?.message || '')));
    check('and one when it is named', /CELL 5 \]/.test((await run('read cell 5 wall'))?.message || '') && !/CELL 6 \]/.test((await run('read cell 5 wall'))?.message || ''));
    check('a shut cell has none to read', /can't make/.test((await run('read cell 2 wall'))?.message || ''));
    check('the slate still reads as itself', /IN CUSTODY/.test((await run('read slate'))?.message || ''));
    check('nobody but staff sees who wrote it', !(await run('read cell 5 wall')).message.includes(`(${p.handle})`));
    // off the table again as a restart would, and then staff
    await loadScratches();
    check('they are still there after a restart', on(five)[0]?.text === 'second thoughts' && on(six).some((l) => l.text === 'room for one more'));
    p.role = 'admin';
    check('staff see who wrote each one, numbered', (await run('read cell 5 wall')).message.includes(`1. second thoughts <span class="text-dim">(${p.handle})</span>`), (await run('read cell 5 wall'))?.message);
    check('a line that is not there cannot be wiped', (await run('scratch wipe 5 4'))?.type === 'error' && (await run('scratch wipe 2'))?.type === 'error' && on(five).length === 1);
    await run('scratch wipe 5 1');
    check('staff can take one line off', on(five).length === 0 && !(await query('SELECT 1 FROM jail_scratches WHERE wall_id=$1', [five.id])).rows.length && on(six).length > 0);
    await run('scratch wipe all');
    check('or the lot, and what was always there stays', rows.every((f) => !on(f).length && board(f).lines.length === (f.flags.cell_wall.old || []).length) && !(await query('SELECT 1 FROM jail_scratches WHERE wall_id = ANY($1)', [ids])).rows.length);
  } finally {
    setBroadcast(was); _test.markFreed(p.id); again();
    p.current_zone = zone; p.role = role; p.sittingOn = sat;
    await query('DELETE FROM jail_scratches WHERE wall_id = ANY($1)', [ids]);
    if (kept.length) await query('INSERT INTO jail_scratches SELECT * FROM jsonb_populate_recordset(NULL::jail_scratches, $1::jsonb)', [JSON.stringify(kept)]);
    await loadScratches();
  }
}

// The three who are always in, the officer's round, and the slate.
async function regulars(run, check, p, L) {
  const Z = _test.CELL_ZONE, mine = (L?.cells || []).filter((c) => c.regular), text = () => describeCells(getZone(Z));
  check('the block has regulars, each a real person with something to say', mine.length === 3 && mine.every((c) => { const n = world.npcs.get(c.regular.npc); return n?.home_zone === Z && n.flags?.parley && n.dialogue_tree?.root && n.chitchat?.length; }), mine.map((c) => c.regular.npc).join());
  seatRegulars();
  const ids = mine.map((c) => c.regular.npc);
  check('each is in their own cell, and nothing lets them out by the clock', mine.every((c) => { const h = cells.held.get(c.regular.npc); return h?.cell === c.cell && h.until === Infinity && world.npcs.get(c.regular.npc).zone_id === Z; }));
  check('the room text says who they are and what they did', mine.every((c) => text().includes(`${world.npcs.get(c.regular.npc).name}, in for ${c.regular.why}`)), text());
  check('and they never take a new prisoner\'s place', !cells.visitors().some(([id]) => ids.includes(id)) && LOCKUP_TUNE.MOST <= mine.length * 2 - ids.length);
  // the cells full: whoever's let out to make room is never one of them
  const in0 = [...cells.held.keys()].filter((id) => !ids.includes(id));
  for (const id of in0) cells.letGo(id);
  const quests = await cells.questNpcs(), spare = [...world.npcs.values()].filter((n) => couldBeHeld(n, quests) && cells.freeNow(n)).slice(0, LOCKUP_TUNE.MOST);
  for (const n of spare) lockUp(n, { reason: 'fighting' });
  check('there is a bed for as many as are let in on top of them', cells.visitors().length === LOCKUP_TUNE.MOST, cells.visitors().length);
  await cells.arrest();
  check('a full block lets a visitor go, never a regular', ids.every((id) => cells.held.has(id)) && cells.visitors().length === LOCKUP_TUNE.MOST - 1, cells.visitors().length);

  // the slate: everybody in a cell, then the players, and the same rows as text
  _test.markImprisoned(p.id, Date.now() + 12.4 * 60_000, 2, { handle: p.handle, charge: 'Assault, Theft, Trespass' });
  const rows = roll(), me = rows.find((r) => r.name === p.handle);
  check('the slate has every regular, visitor and player on it', rows.length === ids.length + cells.visitors().length + _test.roster.size, `${rows.length}`);
  check('a long sheet is its first charge and a count, and the time left is rounded up', me?.charge === 'Assault +2' && me.left === '13 min', JSON.stringify(me));
  check('a regular is chalked up by hand', mine.every((c) => rows.some((r) => r.cell === String(c.cell) && r.left === c.regular.left && r.charge === c.regular.charge)));
  const board = Object.assign({}, ...gatherHookSync('room.boards', Z))[L.slate]?.roll, piece = getZoneFurniture(Z).find((f) => f.id === L.slate);
  check('the room is sent it on the slate\'s own piece', !!piece && board?.rows?.length === rows.length && board.head?.length === 5 && slateBoard('zone_nowhere') === undefined, JSON.stringify(board)?.slice(0, 120));
  const zone = p.current_zone;
  try {
    p.current_zone = Z;
    const said = await run('read slate'), bare = await run('read the roll');
    check('read slate prints it', said?.type === 'output' && said.message.includes(p.handle) && ids.every((id) => said.message.includes(world.npcs.get(id).name.slice(0, 12))), said?.message?.slice(0, 200));
    check('and so does any other word for it', bare?.message === said?.message, bare?.message?.slice(0, 80));
    const sheet = await run('read charge sheet');
    check('the charge sheet still reads as itself', !!sheet && sheet.message !== said.message, sheet?.message?.slice(0, 80));
  } finally { p.current_zone = zone; }
  _test.markFreed(p.id);
  check('somebody let out comes off it', !roll().some((r) => r.name === p.handle));

  // the round, walked at a run: past every cell, to the slate and back upstairs
  const { WALK, K } = LOCKUP_TUNE, was = getBroadcast(), sent = [];
  const o = _test.OFFICERS.map((id) => world.npcs.get(id)).find((n) => n && n.id === _test.onDutyOfficerId());
  check('the round stops at every cell and then at the slate', L.round?.filter((s) => s.cell).length === 6 && L.round.at(-1).slate === true, JSON.stringify(L.round)?.slice(0, 120));
  if (o && !o._heldBy) {
    const seen = new Set(), look = setInterval(() => { const s = cells.stage.get(o.id); if (s) seen.add(s.clip || 'stood'); }, 1);
    try {
      setBroadcast((z, msg, ex, to) => { if (z === Z) sent.push(String(msg?.message || '')); return was?.(z, msg, ex, to); });
      LOCKUP_TUNE.WALK = 400; LOCKUP_TUNE.K = 0.01; cells.hush = 0;
      check('the officer is free to go down', cells.sendRound(Date.now()) === true && o.zone_id === Z && !!cells.scene);
      for (let i = 0; i < 200 && cells.scene; i++) await new Promise((r) => { setTimeout(r, 25); });
      check('he goes back up when it is done', !cells.scene && !o._heldBy && o.zone_id !== Z && !cells.stage.has(o.id), `${o.zone_id} ${o._heldBy}`);
      check('having said something and brought the slate up to date', sent.some((m) => /chalks it in again/.test(m)) && sent.some((m) => [...cells.ROUND_LINES, ...cells.MESS_LINES].some((l) => m.includes(l))), JSON.stringify(sent).slice(0, 200));
      check('writing on it as he does', seen.has('write'), [...seen].join());
    } finally { clearInterval(look); Object.assign(LOCKUP_TUNE, { WALK, K }); setBroadcast(was); }
  }
  for (const [id] of cells.visitors()) cells.letGo(id);
}

// Time off for cleaning, and what's bought on the fine. The limit is the one thing here a player could profit by.
async function workedOff(run, check, p) {
  const Z = _test.CELL_ZONE, MIN = 60_000, zone = p.current_zone;
  const book = async (mins, served = 0) => {
    const { rows } = await query(
      `INSERT INTO jail_prisoners (player_id, cell_zone, release_zone, release_at, stars, held_items, held_credits, fine, charge, created_at)
       VALUES ($1,$2,$3, NOW() + $4 * interval '1 minute', 2, '[]'::jsonb, 0, 100, 'regress', NOW() - $5 * interval '1 minute')
       ON CONFLICT (player_id) DO UPDATE SET release_at = EXCLUDED.release_at, created_at = EXCLUDED.created_at, time_off_ms = 0, fine = 100
       RETURNING release_at`, [p.id, Z, _test.RELEASE_ZONE, mins - served, served]);
    _test.markImprisoned(p.id, rows[0].release_at, 2, { handle: p.handle, charge: 'regress' });
  };
  const row = async () => (await query('SELECT release_at, created_at, time_off_ms, fine FROM jail_prisoners WHERE player_id=$1', [p.id])).rows[0];
  const whole = (r) => new Date(r.release_at) - new Date(r.created_at) + Number(r.time_off_ms);
  const clean = (marks, zoneId = Z) => _test.onCleaned({ player: p, zoneId, marks });
  const stains = getZone(Z).stains;
  try {
    // (the sentence is long enough that nothing here can let them out)
    await book(6000);
    const a = await row(), said = await clean(1), b = await row(), one = new Date(a.release_at) - new Date(b.release_at);
    check('a patch cleaned takes time off', one > 0 && Number(b.time_off_ms) === one && /off your sentence/.test(said || ''), `${one} ${said}`);
    check('three take three times as much', (await clean(3), Number((await row()).time_off_ms)) === one * 4);
    check('the roster and the timer go by the new time', _test.roster.get(p.id).releaseAt === new Date((await row()).release_at).getTime());
    await clean(1e6);
    const c = await row(), third = whole(c) / 3;
    check('all the cleaning there is takes off a third and no more', whole(c) === whole(a) && Math.abs(Number(c.time_off_ms) - third) < 1000 && Number(c.time_off_ms) <= third, `${c.time_off_ms} of ${whole(c)}`);
    const more = await clean(5), d = await row();
    check('past that it takes nothing off and says so', Number(d.time_off_ms) === Number(c.time_off_ms) && +new Date(d.release_at) === +new Date(c.release_at) && /all the time off/.test(more || ''), more);
    // half the sentence served, then twenty cleans at once
    await book(6000, 2500);
    await Promise.all(Array.from({ length: 20 }, () => clean(400)));
    const e = await row();
    check('nor can a lot of cleaning at once get past it', Number(e.time_off_ms) <= whole(e) / 3 && Number(e.time_off_ms) > whole(e) / 3 - 1000, `${e.time_off_ms} of ${whole(e)}`);
    check('a third is of the whole sentence, whatever has been served', Math.abs(whole(e) - 6000 * MIN) < 1000, whole(e));
    check('cleaning anywhere else does nothing for you', (await clean(3, _test.RELEASE_ZONE)) === undefined);

    // the verb itself, off the block's own floor
    await book(6000);
    p.current_zone = Z; getZone(Z).stains = {};
    stainZone(Z, 'dirt'); stainZone(Z, 'dirt');
    const mop = getZoneFurniture(Z).find((f) => f.flags?.cleaning_tool), r = await run('clean');
    check('the mop in the block does the whole floor, and the sentence hears about it', !!mop && filthCount(Z) === 0 && /off your sentence/.test(r?.message || '') && Number((await row()).time_off_ms) === one * 2, r?.message);
    cells.messAt = 0;
    for (let i = 0; i < 20; i++) { cells.messAt = 0; cells.dirty(Date.now()); }
    check('the floor gets dirty again, but only so dirty', filthCount(Z) === LOCKUP_TUNE.MESS_MOST, filthCount(Z));

    // on the fine
    const buy = (item_id, price, extra = {}) => dispatchAction({ type: 'BUY_ON_FINE', actor: p, params: { item_id, price, full: 'enough', out: 'visitor', ...extra }, context: {} });
    const soap = async () => (await query('SELECT id FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, 'item_soap_block'])).rows;
    const had = (await soap()).length, got = await buy('item_soap_block', 15);
    check('what a prisoner buys goes on their fine', got?.granted === true && Number((await row()).fine) === 115 && (await soap()).length === had + 1, JSON.stringify(got));
    await Promise.all(Array.from({ length: 30 }, () => buy('item_soap_block', 15)));
    const f = Number((await row()).fine), full = await buy('item_soap_block', 15);
    check('up to a limit for the stay', f <= 100 + _test.TAB_MOST && f > 100 + _test.TAB_MOST - 15 && full?.type === 'goto_node' && full.node === 'enough' && (await soap()).length === had + (f - 100) / 15, `${f} ${JSON.stringify(full)}`);
    check('a price or an item that is not real buys nothing', (await buy('item_nowhere', 5))?.type === 'error' && (await buy('item_soap_block', -50))?.type === 'error' && Number((await row()).fine) === f);
    check('dialogue can ask whether you are doing time', (await evalCondition({ in_custody: true }, p, {})) === true && (await evalCondition({ in_custody: false }, p, {})) === false);
    // let out: what was bought is yours, what was issued stays
    const bought = (await soap()).length;
    await query(`INSERT INTO player_inventory (id,player_id,item_id,quantity,is_equipped,slot,layer) VALUES ('jail_regress_shoes',$1,'item_basic_shoes',1,1,'feet',2)`, [p.id]);
    await _test.restoreHeld(p.id, []);
    check('let out, you keep what you bought and leave what you were issued', (await soap()).length === bought && !(await query(`SELECT 1 FROM player_inventory WHERE id='jail_regress_shoes'`)).rows.length);
    _test.markFreed(p.id);
    check('and somebody free is sent away', (await buy('item_soap_block', 15))?.node === 'visitor' && (await evalCondition({ in_custody: false }, p, {})) === true);
    await query(`DELETE FROM player_inventory WHERE player_id=$1 AND item_id='item_soap_block' AND id <> ALL($2::text[])`, [p.id, []]);
  } finally {
    p.current_zone = zone; getZone(Z).stains = stains || {};
    emit('player.wiped', { playerIds: [p.id] });   // (off the roster, and the timer with it)
    await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]).catch(() => {});
    await query(`DELETE FROM player_inventory WHERE id='jail_regress_shoes'`).catch(() => {});
  }
  // a bag goes to the desk and comes back with what was in it
  const bid = `jailbag_${p.id}`;
  await query('DELETE FROM player_inventory WHERE player_id=$1', [bid]).catch(() => {});
  await query(`INSERT INTO player_inventory (id,player_id,item_id,quantity,container_id) VALUES ($1,$2,'item_soap_block',1,NULL),($3,$2,'item_ration',2,$1)`, [`${bid}_b`, bid, `${bid}_in`]);
  await _test.restoreHeld(bid, await _test.confiscate(bid, 'JailTest'));
  const back = (await query('SELECT id, item_id, container_id FROM player_inventory WHERE player_id=$1', [bid])).rows, bag = back.find((r) => r.item_id === 'item_soap_block'), inside = back.find((r) => r.item_id === 'item_ration');
  check('a bag comes back with what was in it still in it', !!bag && inside?.container_id === bag.id, JSON.stringify(back));
  await query('DELETE FROM player_inventory WHERE player_id=$1', [bid]).catch(() => {});
}

// Dying wanted, played through at a twenty-fifth of its length (arrival.js): booked with nothing on, out of the vat, the
// officer up from Holding, the jumpsuit, then the charge sheet, in that order, and the officer gone back to his desk.
async function arrivals(run, check, p) {
  const { VAT_CYCLE } = await import('../../client/game/js/panels/room-vatcycle.js');
  check('the arrival runs on the vat cycle the client plays', ['tube', 'drained', 'dressed', 'done'].every((k) => CYCLE[k] === VAT_CYCLE[k]) && CYCLE.shut === VAT_CYCLE.close[1], JSON.stringify(CYCLE));
  check('an officer is called by their surname in a line, not their rank', firstName({ name: 'Detention Officer Kohl' }) === 'Kohl' && firstName({ name: 'Minnow Kasprzak' }) === 'Minnow' && firstName({ name: 'The Chorus' }) === 'The Chorus');
  check('and its two stops put the hold after the soak', when(CYCLE.tube) === 0 && when(CYCLE.drained) === 3600 + ARRIVAL_TUNE.SOAK && when(CYCLE.dressed) === 5800 + ARRIVAL_TUNE.SOAK + ARRIVAL_TUNE.HOLD);
  const Z = _test.CELL_ZONE, V = getZone(Z)?.flags?.lockup?.vat;
  check('the block says where the vat stands you and where the officer does', ['out', 'post', 'give'].every((k) => Array.isArray(V?.[k])), JSON.stringify(V));
  if (!V) return;
  const suit = 'item_prison_jumpsuit', worn = async () => (await query('SELECT item_id FROM player_inventory WHERE player_id=$1 AND is_equipped=1', [p.id])).rows.map((r) => r.item_id);
  const kept = (await query('SELECT * FROM player_inventory WHERE player_id=$1', [p.id])).rows, was = getBroadcast(), zone = p.current_zone, credits = p.credits, K = ARRIVAL_TUNE.K, sent = [];
  const play = async (vat) => {
    sent.length = 0;
    await setFlag('player', 'wanted', '2', p);
    const o = await _test.onRespawnZone(p, null);
    if (vat) {
      check('dying wanted books you with custody taken and nothing put on you yet', o?.zone === Z && o.custody === true && o.skipOutfit === true && o.jailed?.vat === true && !(await worn()).length, JSON.stringify(o)?.slice(0, 160));
      check('and nobody charges you for that', p._vatDressing === true);
    }
    getZone(zone)?.players?.delete(p.id); getZone(Z)?.players?.add(p.id); p.current_zone = Z;
    await _test.comeRound({ player: p, override: o });
    return o;
  };
  const at = (f) => sent.findIndex(f), line = (pool) => at((m) => pool.some((l) => String(m.message || '').includes(l.split('$m')[0])));
  try {
    setBroadcast((z, msg, ex, to) => { if (to === p.id || z === Z) sent.push(msg); return was?.(z, msg, ex, to); });
    ARRIVAL_TUNE.K = 0.04; arrival.reset();
    await play(true);
    const seq = [line(LINES.HELLO), line(LINES.WHY), line(LINES.PUT_ON), line(LINES.SHEET), at((m) => m.type === 'arrest_notice'), line(LINES.CELLS)];
    check('the officer talks, throws the jumpsuit, then gives the charge sheet', seq.every((i, k) => i >= 0 && (!k || i > seq[k - 1])), JSON.stringify(seq));
    check('the cash in the header goes to nothing as you are booked', at((m) => m.type === 'player_update' && m.credits === 0) >= 0);
    check('the jumpsuit is on you, and what the room draws you in', (await worn()).includes(suit) && (p._wornLook || []).some((w) => w.name === 'prison jumpsuit'), JSON.stringify(p._wornLook));
    check('and not a vat suit as well', !(await worn()).some((id) => /vat_suit/.test(id)), JSON.stringify(await worn()));
    const officers = _test.OFFICERS.map((id) => world.npcs.get(id));
    check('the officer goes back up after', officers.every((o) => !o?._heldBy && o?.zone_id !== Z && !cells.stage.has(o?.id)), JSON.stringify(officers.map((o) => [o?.id, o?.zone_id, o?._heldBy])));
    // the vat's still shutting: the next one in wakes on the gangway, dressed, and still gets the sheet
    ARRIVAL_TUNE.K = 1;
    check('the vat takes one at a time', !vatFree(Date.now()) || CYCLE.shut * 0.04 < 1000);
    // with nobody to spare, nothing waits on an officer
    ARRIVAL_TUNE.K = 0.04; arrival.reset();
    for (const o of officers) if (o) o._heldBy = 'test';
    await play(false);
    check('with no officer free you are still dressed and told', (await worn()).includes(suit) && at((m) => m.type === 'arrest_notice') >= 0 && line(LINES.HELLO) < 0 && at((m) => /on a hook/.test(m.message || '')) >= 0);
    for (const o of officers) if (o) o._heldBy = null;
  } finally {
    ARRIVAL_TUNE.K = K; arrival.reset();
    await run('room close');   // the vat opened the block's 3-D view for them
    setBroadcast(was);
    _test.markFreed(p.id);
    await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]);
    await query('DELETE FROM player_inventory WHERE player_id=$1', [p.id]);
    for (const r of kept) await query(`INSERT INTO player_inventory (${Object.keys(r).join(',')}) VALUES (${Object.keys(r).map((_, i) => '$' + (i + 1)).join(',')})`, Object.values(r).map((v) => (v && typeof v === 'object' && !(v instanceof Date) ? JSON.stringify(v) : v)));
    await setFlag('player', 'wanted', '0', p);
    await query('UPDATE players SET credits=$1 WHERE id=$2', [credits, p.id]).catch(() => {});
    p.credits = credits; p._vatDressing = false;
    getZone(Z)?.players?.delete(p.id); getZone(zone)?.players?.add(p.id); p.current_zone = zone;
    await recomputeEquipped(p).catch(() => {});
  }
}

// The grate in the wash block (grate.js): what it takes, what being caught costs, and that only a prisoner going out
// through it is an escape.
async function throughTheDrain(run, check, p) {
  const W = washZone(), inside = grate.innerRow(), out = inside?.flags.drain_grate.to, far = out && getZoneFurniture(out).find((f) => f.flags?.drain_grate);
  check('the grate is one thing with two sides, and an officer can stand at one of them', !!inside && getZone(W)?.flags?.cell_block === true && far?.flags.drain_grate.to === W && ['door', 'stop', 'near', 'by'].every((k) => inside.flags.drain_grate[k]?.length === 2) && !far.flags.drain_grate.stop, `${W} ${out} ${far?.id}`);
  check('and it is not a way out the map or the d-pad knows about', !Object.values(getZone(W)?.exits || {}).includes(out) && !Object.values(getZone(out)?.exits || {}).includes(W));
  if (!inside || !far) return;
  const home = p.current_zone, was = getBroadcast(), { WALK, K } = LOCKUP_TUNE, SPOON = 'item_filed_spoon', heard = [];
  const go = (z) => { removePlayerFromZone(p.id, p.current_zone); addPlayerToZone(p.id, z); p.current_zone = z; };
  const row = async () => (await query('SELECT release_at, charge FROM jail_prisoners WHERE player_id=$1', [p.id])).rows[0];
  const has = async () => (await query('SELECT 1 FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, SPOON])).rows.length;
  const spoon = () => dispatchAction({ type: 'GRANT_ITEM', actor: p, params: { item_id: SPOON, quantity: 1, once: false }, context: {} });
  // a while at it, as the one-second sweep has it
  const work = async (ms) => { let now = Date.now(); for (let left = ms; left > 0; left -= 2000) { now += 2000; await runActivityTick(now); } if (p.unscrewState) p.unscrewState.at = Date.now(); };
  const book = async () => {
    const { rows } = await query(
      `INSERT INTO jail_prisoners (player_id, cell_zone, release_zone, release_at, stars, held_items, held_credits, fine, charge)
       VALUES ($1,$2,$3, NOW() + interval '20 minutes', 2, '[]'::jsonb, 70, 100, 'regress')
       ON CONFLICT (player_id) DO UPDATE SET release_at = EXCLUDED.release_at, charge = EXCLUDED.charge RETURNING release_at`, [p.id, _test.CELL_ZONE, _test.RELEASE_ZONE]);
    _test.markImprisoned(p.id, rows[0].release_at, 2, { handle: p.handle, charge: 'regress' });
  };
  try {
    setBroadcast((z, msg, ex, to) => { heard.push([z, String(msg?.message || '')]); return was?.(z, msg, ex, to); });
    grate.reset(); p.posture = 'standing'; p.sittingOn = null;
    check('there is nothing to unscrew anywhere else', (await run('unscrew grate'))?.type === 'error' && (await run('crawl'))?.type === 'error');
    go(W); await book();
    check('it takes something to turn the screws with', /screwdriver/.test((await run('unscrew grate'))?.message || '') && p.posture === 'standing');
    check('and it is still on, so there is no way through', /still on/.test((await run('crawl'))?.message || '') && p.current_zone === W);
    await spoon();
    const start = await run('unscrew');
    check('with a spoon you get down to it', p.posture === grate.POSTURE && p._doing?.clip === 'scavenge' && /filed-down spoon/.test(start?.message || ''), start?.message);
    check('the piece offers it, and shows somebody at it', grateActs(inside)?.[0].verb === 'unscrew' && grateState(W)?.[inside.id]?.grate.busy === true && grateState('zone_nowhere') === undefined);
    await work(GRATE_TUNE.SCREW + 2000);
    check('one screw at a time', grate.G.done >= GRATE_TUNE.SCREW && grateState(W)[inside.id].grate.out === 1 && !grateOff(), JSON.stringify(grateState(W)));
    await run('stand'); await runActivityTick(Date.now());
    check('getting up keeps what you have done, and leaves it looking right', !p.unscrewState && !p._doing && p.posture === 'standing' && grateState(W)[inside.id].grate.out === 1 && grateState(W)[inside.id].grate.busy === false);

    // an officer looks in: nothing to see, then somebody at it
    LOCKUP_TUNE.WALK = 400; LOCKUP_TUNE.K = 0.01; cells.hush = 0;
    const o = world.npcs.get(_test.onDutyOfficerId()), round = async () => { const sent = cells.sendRound(Date.now()); for (let i = 0; i < 200 && cells.scene; i++) await new Promise((r) => { setTimeout(r, 25); }); return sent; };
    if (o && !o._heldBy) {
      heard.length = 0;
      const before = await row();
      check('with somebody only in the wash block, he still comes down', (await round()) === true && o.zone_id !== W && !o._heldBy, `${o.zone_id} ${o._heldBy}`);
      const said = heard.filter(([z]) => z === W).map(([, m]) => m);
      check('and you hear him before you see him', said.findIndex((m) => /Boots on the stair/.test(m)) >= 0 && said.findIndex((m) => /Boots on the stair/.test(m)) < said.findIndex((m) => /looks round/.test(m)), JSON.stringify(said));
      check('stood up, you are only having a wash', (await has()) === 1 && +new Date((await row()).release_at) === +new Date(before.release_at) && grate.G.done > 0);
      await run('unscrew grate');
      await round();
      const after = await row();
      check('found at it, you lose the spoon and get longer', (await has()) === 0 && new Date(after.release_at) - new Date(before.release_at) > 0 && Math.abs(_test.roster.get(p.id).releaseAt - new Date(after.release_at)) < 5, `${await has()} ${after.release_at}`);
      check('it goes on the sheet, once', after.charge === 'regress, tampering with a drain' && _test.roster.get(p.id).charge === after.charge, after.charge);
      check('and the screws go back in', grate.G.done === 0 && p.posture === 'standing' && !p.unscrewState && !grate.G.officer);
    }

    // all four, and out
    await spoon(); await run('unscrew grate');
    await work(GRATE_TUNE.SCREW * 4 + 4000);
    check('four screws and it is off', grateOff() && p.posture === 'standing' && grateActs(inside)[0].verb === 'crawl' && /off the wall/.test(describeDrain(getZone(W)) || '') && !!describeDrain(getZone(out)));
    const wentOut = await run('crawl');
    for (let i = 0; i < 80 && _test.roster.has(p.id); i++) await new Promise((r) => { setTimeout(r, 25); });
    check('out through it is an escape', wentOut?.type === 'move' && p.current_zone === out && !(await row()) && !_test.roster.has(p.id), `${p.current_zone}`);
    for (let i = 0; i < 80 && !heard.some(([, m]) => /one short/.test(m)); i++) await new Promise((r) => { setTimeout(r, 25); });
    const stars = await dispatchAction({ type: 'WANTED_STARS', actor: p }).catch(() => null);
    check('and you are wanted for it', heard.some(([z, m]) => z === _test.CELL_ZONE && /one short/.test(m)) && Number(stars?.stars) >= 2, JSON.stringify(stars));
    await dispatchAction({ type: 'WANTED_CLEAR', actor: p }).catch(() => {});
    // somebody who came in owing still owes
    const cash = async () => (await query('SELECT credits FROM players WHERE id=$1', [p.id])).rows[0]?.credits, had = await cash();
    if (Number.isFinite(had)) {
      go(W); await book();
      await query('UPDATE jail_prisoners SET held_credits = -45 WHERE player_id=$1', [p.id]);
      await run('crawl');
      for (let i = 0; i < 80 && _test.roster.has(p.id); i++) await new Promise((r) => { setTimeout(r, 25); });
      for (let i = 0; i < 80 && (await cash()) === had; i++) await new Promise((r) => { setTimeout(r, 25); });
      check('breaking out does not clear a debt', (await cash()) === had - 45 && p.credits === had - 45, `${had} ${await cash()} ${p.credits}`);
      await query('UPDATE players SET credits=$1 WHERE id=$2', [had, p.id]); p.credits = had;
      await dispatchAction({ type: 'WANTED_CLEAR', actor: p }).catch(() => {});
    }
    // the other way, by somebody who isn't doing time
    heard.length = 0;
    const back = await run('crawl');
    await new Promise((r) => { setTimeout(r, 60); });
    check('in through it is only a visit', back?.type === 'move' && p.current_zone === W && !(await row()) && !heard.some(([, m]) => /alarm/i.test(m)), JSON.stringify(heard));
    grate.screwedBack();
    check('put back, it is shut from both sides', !grateOff() && !describeDrain(getZone(W)) && /still on/.test((await run('crawl'))?.message || ''));
  } finally {
    Object.assign(LOCKUP_TUNE, { WALK, K }); setBroadcast(was); grate.reset();
    delete p.unscrewState; p._doing = null; p.posture = 'standing'; _test.markFreed(p.id);
    await query('DELETE FROM jail_prisoners WHERE player_id=$1', [p.id]);
    await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, SPOON]);
    await dispatchAction({ type: 'WANTED_CLEAR', actor: p }).catch(() => {});
    go(home);
  }
}
