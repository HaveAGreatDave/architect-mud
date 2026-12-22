// Prologue plugin regression suite — run by tests/regress.js (never in production).
import { query } from '../../server/models/db.js';
import { getRegisteredMoveGates } from '../../server/engine/movement-gates.js';
import { clearFlag, setFlag } from '../../server/engine/flags.js';
import { getNetXp } from '../../server/engine/ip.js';
import { availableActions } from '../../server/engine/specializedActions.js';
import { dispatchAction } from '../../server/engine/actions.js';
import { getAllZones, registerTransientZone, removeTransientZone } from '../../server/engine/world.js';
import { isClimateExempt, getZoneApparentTemperature } from '../../server/engine/environment.js';
import { driftBodyTemperature } from '../../server/engine/gameLoop.js';
import { _test } from './index.js';
import { enterInstance, instanceOf, dropInstances, copyId, _liveInstances } from '../../server/engine/instances.js';
import { getZone, getZoneFurniture, getZoneNpcs, getNpc, templateOf, persistableZone } from '../../server/engine/world.js';
import { exitTargets } from '../../server/engine/exits.js';

export default async function regress({ check }) {
  const {
    prologueMoveGate, useHolosign, useHolocaster, readHolosign,
    Z_INBETWEEN, Z_LATTICE, Z_BROADCAST,
    ITEM_HOLOCASTER,
    F_ALIGNED, F_INTERFACED, F_BROADCAST,
    cmdTutorial, F_TOUR_ASKED, F_TOUR_TAKEN, isSet,
    coldwaterSkyline, coldwaterShore, readTwocellAdvert, Z_CLONEVAT,
    cmdTabletDone, pointAtAdvert, autoReadAdvert, F_ADVERT, F_ADVERT_READ,
    LOG_TOUR, LOG_TABLET_TOUR,
    NUDGES, NUDGE_DELAYS, NUDGE_TIMERS, armNudge, clearNudge, stepOfBeacon,
    onTerminalOpened,
  } = _test;

  // ── The intro is instanced: each player walks their own copy of its four rooms ──
  {
    const pa = { id: 'regress_inst_a' }, pb = { id: 'regress_inst_b' };
    const za = enterInstance(pa, Z_INBETWEEN), zb = enterInstance(pb, Z_INBETWEEN);
    check('instance: two players get two different copies of the In Between', za !== zb && za === copyId(Z_INBETWEEN, pa.id) && !!getZone(za) && !!getZone(zb), `${za} ${zb}`);
    check('instance: a copy knows its template', templateOf(za) === Z_INBETWEEN && instanceOf(za)?.owner === pa.id && instanceOf(za)?.group === 'intro');
    check('instance: exits inside the group point at the copies', exitTargets(getZone(za), 'north')[0] === copyId(Z_LATTICE, pa.id));
    check('instance: the exit out of the group goes to the real world', exitTargets(getZone(copyId('zone_the_collapse', pa.id)), 'north')[0] === Z_CLONEVAT);
    check('instance: furniture is copied', getZoneFurniture(copyId(Z_LATTICE, pa.id)).length === getZoneFurniture(Z_LATTICE).length && getZoneFurniture(Z_LATTICE).length > 0);
    check('instance: NPCs are copied', getZoneNpcs(za).length === getZoneNpcs(Z_INBETWEEN).length && getZoneNpcs(za).every((n) => n.id.endsWith('~' + pa.id)));
    check('instance: a copy saves as its template', persistableZone({ current_zone: za, anchor_zone: 'zone_start' }) === Z_INBETWEEN);
    check('instance: entering again reuses the same copy', enterInstance(pa, Z_LATTICE) === copyId(Z_LATTICE, pa.id) && _liveInstances() >= 2);
    check('instance: a room outside any group is left alone', enterInstance(pa, Z_CLONEVAT) === Z_CLONEVAT);
    dropInstances(pa.id); dropInstances(pb.id);
    check('instance: dropping removes the copies', !getZone(za) && !getZone(zb) && !getZoneFurniture(copyId(Z_LATTICE, pa.id)).length);
  }

  // ── The cold open's skyline manifest ───────────────────────────────────────
  // The closing flythrough renders the REAL city, so this is the one thing in
  // the cinematic that can break from a content edit rather than a code one:
  // rename a building_type, move a tile out of region_coldwater, and the cold
  // open quietly loses a tower. Assert the shape and that it's actually
  // Coldwater — a manifest that silently comes back empty would fall through to
  // the client's procedural stand-in and nobody would ever notice.
  const sky = coldwaterSkyline();
  check('skyline manifest is a non-empty array', Array.isArray(sky) && sky.length > 20, `n=${sky?.length}`);
  check('skyline entries are {x,y,t,f}', sky.every(b =>
    Number.isFinite(b.x) && Number.isFinite(b.y) && typeof b.t === 'string' && Number.isFinite(b.f)));
  check('skyline is Coldwater, not The Reach', sky.every(b => b.y <= 960));
  // `n` (building name) and `e` (entrance) are what let the cold open draw a building's REAL shape
  // rather than a box — the name resolves a landmark to its own model, the entrance is the frame
  // that model's geometry is laid out in. Both are optional per entry (plenty of tiles are a plain
  // typed building with no name), so assert the TYPES when present and that the city as a whole
  // still carries them: a rename or a lost `facade` tag that emptied either one would silently
  // downgrade every landmark in the flythrough back to a generic box.
  check('skyline n/e are well-formed when present', sky.every(b =>
    (b.n === undefined || (typeof b.n === 'string' && b.n.length > 0))
    && (b.e === undefined || ['north', 'south', 'east', 'west'].includes(b.e))));
  check('skyline still carries named landmarks', sky.filter(b => b.n).length > 5, `named=${sky.filter(b => b.n).length}`);
  check('skyline still carries entrances', sky.filter(b => b.e).length > 5, `withEntrance=${sky.filter(b => b.e).length}`);
  check('skyline is cached (same array identity)', coldwaterSkyline() === sky);

  // The coastline the flythrough traces. Same failure mode as the skyline: a
  // terrain repaint that stopped water meeting land would empty this and the
  // cold open would just quietly lose its shore.
  const shore = coldwaterShore();
  check('shore manifest is a non-empty array', Array.isArray(shore) && shore.length > 20, `n=${shore?.length}`);
  check('shore runs are [x,y,dir,len]', shore.every(r =>
    r.length === 4 && r.every(Number.isFinite) && (r[2] === 0 || r[2] === 1) && r[3] > 0));
  check('shore is cached (same array identity)', coldwaterShore() === shore);

  // ── No climate in the corridor ─────────────────────────────────────────────
  // A new player is naked until the vat dresses them, and the Inbetween is an
  // is_interior power zone, so the drift read a bare body in a 20C room and said
  // "You start to shiver." before the first step. The corridor has no weather on
  // the HUD; it must not have it on the body either.
  {
    const corridor = getAllZones().filter(z => z.flags?.prologue).map(z => z.id);
    check('the corridor has rooms flagged prologue', corridor.length >= 4, corridor.join(','));
    check('every prologue room is climate-exempt', corridor.every(isClimateExempt),
      corridor.filter(id => !isClimateExempt(id)).join(','));
    check('real weather begins at the vat', !isClimateExempt(Z_CLONEVAT));

    // Aim bare skin at a 50-degree deficit in whatever room it is: deep enough
    // that any body with a climate shivers, so the corridor passing means something.
    const control = `zone_regress_prologue_climate_${process.pid}`;
    registerTransientZone({ id: control, name: 'Regress Climate Room', description: 'A room.', exits: {}, flags: { is_interior: true } });
    const bare = (zoneId, over = {}) => ({
      current_zone: zoneId, body_temp_c: 37.0, insulation: 0, wetness: 0, stamina: 100, thirst: 100,
      _lastMoveAt: 0, exposurePenalty: getZoneApparentTemperature(zoneId, 0) + 40, ...over,
    });
    try {
      const outside = bare(control);
      driftBodyTemperature(outside, 5);
      check('the same bare body shivers in a room with a climate', outside._shivering === true, String(outside._shivering));

      const inside = bare(Z_INBETWEEN);
      driftBodyTemperature(inside, 5);
      check('a bare body in the Inbetween does not shiver', inside._shivering === false, String(inside._shivering));
      check('its core holds at 37', inside.body_temp_c === 37.0, String(inside.body_temp_c));
      check('and it pays no stamina for a shiver it is not having', inside.stamina === 100, String(inside.stamina));

      const hot = bare(Z_INBETWEEN, { exposurePenalty: 0, insulation: 60 });
      driftBodyTemperature(hot, 5);
      check('nor does it sweat however much it wears', hot._sweating === false && hot.thirst === 100, `${hot._sweating} ${hot.thirst}`);

      const chilled = bare(Z_INBETWEEN, { body_temp_c: 34.0 });
      driftBodyTemperature(chilled, 5);
      check('a core that arrives cold settles back toward 37', chilled.body_temp_c > 34.0 && chilled.body_temp_c <= 37.0, String(chilled.body_temp_c));
    } finally {
      removeTransientZone(control);
    }
  }


  // The stat gift + holocaster grant write player-scoped rows (FKs to players),
  // so this needs a REAL players row — the harness's shared player is in-memory
  // only. Make a throwaway with a known XP budget so the "off the books" check
  // is meaningful.
  const p = { id: `prologue_regress_${process.pid}`, handle: `PrologueRegress${process.pid}` };
  const cleanup = async () => {
    await query('DELETE FROM player_inventory WHERE player_id=$1', [p.id]).catch(() => {});
    await query('DELETE FROM player_flags WHERE player_id=$1', [p.id]).catch(() => {});
    await query('DELETE FROM player_skills WHERE player_id=$1', [p.id]).catch(() => {});
    await query('DELETE FROM players WHERE id=$1', [p.id]).catch(() => {});
  };
  const flags = [F_ALIGNED, F_INTERFACED, F_BROADCAST, 'prologue_collapse_open', 'prologue_broadcast_played'];
  await cleanup();
  await query(
    'INSERT INTO players (id, username, handle, password_hash, bonus_xp) VALUES ($1,$2,$3,$4,1800)',
    [p.id, p.id, p.handle, 'x']
  );

  // ── A login in the Inbetween shuts every door again ───────────────────────
  {
    const { resetIntroDoors, DOOR_FLAGS } = _test;
    for (const f of [...DOOR_FLAGS, F_INTERFACED]) await setFlag('player', f, 'true', p);
    await resetIntroDoors(p);
    const open = [];
    for (const f of DOOR_FLAGS) if (await isSet(p, f)) open.push(f);
    check('reset: every intro door is shut again', !open.length, open.join(','));
    check('reset: the lattice can be touched again', !(await isSet(p, F_INTERFACED)));
    check('reset: the lattice gift is remembered as paid', await isSet(p, 'prologue_lattice_given'));
    const { rows } = await query('SELECT 1 FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, ITEM_HOLOCASTER]);
    check('reset: the X-90 waits on the sign, not in the pack', rows.length === 0, `n=${rows.length}`);
    await query('DELETE FROM player_inventory WHERE player_id=$1', [p.id]);
    for (const f of [...DOOR_FLAGS, F_INTERFACED, 'prologue_lattice_given']) await clearFlag('player', f, p);
  }

  // ── Move gate is wired ─────────────────────────────────────────────────────
  check('prologue move gate registered', getRegisteredMoveGates().includes('prologue'));

  // ── The pipe's shutter ─────────────────────────────────────────────────────
  // Shut until the Architect has spoken (a flag); back south to the chair is never shut. Only the open cases are
  // driven here: the shut one starts the speech's timers.
  {
    const { prologueMoveGate: gate, F_ARCH_SPOKE, ARCH_LINES, Z_COLLAPSE: ZC, Z_BROADCAST: ZB, Z_CLONEVAT: ZV } = _test;
    check('the head says "everything fits within the plan"', ARCH_LINES.some((l) => /everything fits within the plan/i.test(l)));
    const at = { ...p, current_zone: ZC };
    check('back to the chair is never behind the shutter', (await gate({ player: at, to: { id: ZB } })) === undefined);
    await setFlag('player', F_ARCH_SPOKE, 'true', p);
    check('once it has spoken, the pipe is open', (await gate({ player: at, to: { id: ZV } })) === undefined);
    await clearFlag('player', F_ARCH_SPOKE, p);
  }

  // ── The clone-vat advert ───────────────────────────────────────────────────
  // `read` is a global verb (bulletins, job boards), so the two things that
  // matter are that this handler stays out of everyone else's way and that the
  // destination it offers still exists. The zone NAME is what `gps` resolves
  // against — rename that tile and the "show me the way" link silently 404s.
  const advertElsewhere = await readTwocellAdvert(['advert'], 'read advert', { ...p, current_zone: Z_LATTICE });
  check('read advert is inert outside the clone vat', advertElsewhere === undefined);
  const advertOther = await readTwocellAdvert(['bulletin'], 'read bulletin', { ...p, current_zone: Z_CLONEVAT });
  check('read <not the advert> falls through', advertOther === undefined);
  const twocell = await query(`SELECT name FROM zones WHERE id='zone_district_920_903'`);
  check('the advert has somewhere to send you', twocell.rows[0]?.name === "O'Toole's Surplus", twocell.rows[0]?.name);

  // ── The poster beat waits for the tablet walkthrough ───────────────────────
  // The nudge used to fire on a timer; it now fires when the client says the
  // tablet tutorial is over (`tabletdone`) or when the server's own backstop
  // gives up. Two things must hold: it happens EXACTLY ONCE (it raises a flag,
  // and a doubled nudge is two shimmering posters and a repeated paragraph), and
  // it never fires anywhere but the vat — `tabletdone` is a replayable client
  // echo, so a veteran replaying `tutorial tablet` in a bar must get nothing.
  await clearFlag('player', F_ADVERT, p);
  await cmdTabletDone([], 'tabletdone', { ...p, current_zone: Z_LATTICE });
  check('tabletdone outside the vat leaves the poster beat unspent', !(await isSet(p, F_ADVERT)));
  await cmdTabletDone([], 'tabletdone', { ...p, current_zone: Z_CLONEVAT });
  check('tabletdone in the vat spends the poster beat', await isSet(p, F_ADVERT));
  await pointAtAdvert({ ...p, current_zone: Z_CLONEVAT });
  check('the poster beat is once-only', await isSet(p, F_ADVERT));   // flag-guarded; no throw, no re-send
  await clearFlag('player', F_ADVERT, p);

  // ── …and reads it FOR you if you never do ─────────────────────────────────
  // The nudge is the only signpost in the prologue, so it can't depend on the
  // player typing anything. Same guarantees as the nudge: vat-only, once-only,
  // and a deliberate read stands the backstop down rather than doubling it.
  await clearFlag('player', F_ADVERT_READ, p);
  await autoReadAdvert({ ...p, current_zone: Z_LATTICE });
  check('the auto-read never fires outside the vat', !(await isSet(p, F_ADVERT_READ)));
  await readTwocellAdvert(['advert'], 'read advert', { ...p, current_zone: Z_CLONEVAT }, () => {});
  check('reading the advert stands the auto-read down', await isSet(p, F_ADVERT_READ));
  await autoReadAdvert({ ...p, current_zone: Z_CLONEVAT });
  check('the auto-read is once-only', await isSet(p, F_ADVERT_READ));
  await clearFlag('player', F_ADVERT_READ, p);

  // ── No tablet in the corridor ─────────────────────────────────────────────
  // The device is issued at the vat, so every door into the shell has to refuse
  // while you're in a prologue-flagged room — including `tabletnav`, which is
  // what `codex`/`map`/`gear` and the client's own nav all come through.
  {
    const { commands: tabletCmds } = await import('../tablet/index.js');
    const inCorridor = { ...p, current_zone: Z_INBETWEEN };
    const t1 = await tabletCmds.tablet([], 'tablet', inCorridor);
    check('tablet refused in the prologue corridor', t1?.type === 'system' && /no tablet/i.test(t1.message || ''), JSON.stringify(t1)?.slice(0, 80));
    const t2 = await tabletCmds.tabletnav(['codex'], 'codex', inCorridor);
    check('tabletnav refused in the prologue corridor too', t2?.type === 'system' && /no tablet/i.test(t2.message || ''), JSON.stringify(t2)?.slice(0, 80));
    const t2s = await tabletCmds.tabletnav(['settings'], 'tabletnav settings', inCorridor);
    check('…except Settings, which the header cog opens during the intro', t2s?.type === 'tablet_panel' && t2s.appId === 'settings', JSON.stringify(t2s)?.slice(0, 80));
    const t3 = await tabletCmds.tablet([], 'tablet', { ...p, current_zone: Z_CLONEVAT });
    check("…and opens normally the moment you're out of it", t3?.type === 'tablet_panel', JSON.stringify(t3)?.slice(0, 60));
  }

  // ── Gate 1: north out of The Inbetween (→ The Lattice) needs alignment ──────
  const g1blocked = await prologueMoveGate({ player: { ...p, current_zone: Z_INBETWEEN }, to: { id: Z_LATTICE } });
  check('inbetween→lattice blocked before alignment', g1blocked?.block === true, JSON.stringify(g1blocked)?.slice(0, 60));

  // …and bringing the terminal up is all it takes. Nobody is made to change
  // their shape: no appearance.changed fires here, only the open.
  await onTerminalOpened({ actor: { ...p, current_zone: Z_LATTICE } });
  check('opening a terminal outside the Inbetween aligns nobody', !(await isSet(p, F_ALIGNED)));
  await onTerminalOpened({ actor: { ...p, current_zone: Z_INBETWEEN } });
  check('opening the terminal aligns you', await isSet(p, F_ALIGNED));
  const g1open = await prologueMoveGate({ player: { ...p, current_zone: Z_INBETWEEN }, to: { id: Z_LATTICE } });
  check('inbetween→lattice opens without changing a thing', g1open === undefined, JSON.stringify(g1open)?.slice(0, 60));

  // ── The holosign self-gates outside the lattice ────────────────────────────
  const wrongZone = await useHolosign(['holosign'], 'use holosign', { ...p, current_zone: Z_INBETWEEN });
  check('use holosign is inert outside the lattice', wrongZone === undefined);

  // ── `read holosign` is an alias for examining it ───────────────────────────
  // Scoped to the lattice and to the holosign: the global `read` verb still
  // belongs to bulletins and job boards, so both of those must fall through.
  const readWrongZone = await readHolosign(['holosign'], 'read holosign', { ...p, current_zone: Z_INBETWEEN });
  check('read holosign is inert outside the lattice', readWrongZone === undefined);
  const readOther = await readHolosign(['board'], 'read board', { ...p, current_zone: Z_LATTICE });
  check('read <not the holosign> falls through', readOther === undefined);
  const readIt = await readHolosign(['holosign'], 'read holosign', { ...p, current_zone: Z_LATTICE });
  check('read holosign answers like examine', readIt !== undefined && readIt?.type !== 'error', readIt?.type);
  const readCaster = await readHolosign(['holocaster'], 'read holocaster', { ...p, current_zone: Z_LATTICE });
  check("read holocaster isn't swallowed by the holosign", readCaster === undefined);
  // …but it must NOT advertise itself. `read` is registered ungated precisely so
  // the reverse lookup can't offer it on the sign's room link as a second door —
  // examine is the one door, and USE is what you click from there.
  const signActions = availableActions({ flags: { prologue_holosign: true } });
  check("read isn't advertised on the holosign", !signActions.includes('read'), signActions.join(','));
  check('use IS advertised on the holosign', signActions.includes('use'), signActions.join(','));

  // ── The attendant's dialogue drives the first two beacons ──────────────────
  // Authored flat on the nodes, so this is really a check that the content and
  // the action agree — the failure mode is a silent no-op in front of a new
  // player, which nothing else would catch.
  // ⚠ AS A PLAYER WHO HAS NOT USED THE TERMINAL YET. `p` was aligned above ("opening the terminal
  // aligns you"), and the handler never re-lights the terminal for somebody already past it, so
  // asked as `p` the describe line correctly lit nothing and this read as the content being broken.
  await clearFlag('player', F_ALIGNED, p);
  const fakeActor = { id: p.id, _prologueBeacons: [] };
  const seenSet = () => (fakeActor._prologueBeacons || []).map(b => b.join(' '));
  const talkNode = await dispatchAction({ type: 'PROLOGUE_BEACON', actor: fakeActor, params: { at: 'none' } });
  check('PROLOGUE_BEACON none is accepted', talkNode?.type !== 'error', talkNode?.message);
  check('talking to the attendant leaves nothing lit', seenSet().length === 0, seenSet().join('|'));
  const descNode = await dispatchAction({ type: 'PROLOGUE_BEACON', actor: fakeActor, params: { at: 'terminal' } });
  check('PROLOGUE_BEACON terminal is accepted', descNode?.type !== 'error', descNode?.message);
  check('the describe line lights the terminal, alone', seenSet().length === 1 && seenSet()[0].includes('MORPHEX'), seenSet().join('|'));
  // …and not for somebody who has already used it: a replayed dialogue leaves it dark.
  await setFlag('player', F_ALIGNED, 'true', p);
  fakeActor._prologueBeacons = [];
  await dispatchAction({ type: 'PROLOGUE_BEACON', actor: fakeActor, params: { at: 'terminal' } });
  check('the describe line does not re-light the terminal once you have used it', seenSet().length === 0, seenSet().join('|'));
  const bogus = await dispatchAction({ type: 'PROLOGUE_BEACON', actor: fakeActor, params: { at: 'nowhere' } });
  check('PROLOGUE_BEACON rejects an unknown target', bogus?.type === 'error');

  // The attendant's tree actually carries those actions (content, not code).
  const att = await query(`SELECT dialogue_tree FROM npcs WHERE id='npc_attendant_inbetween'`);
  const tree = att.rows[0]?.dialogue_tree || {};
  const actionAt = (node) => (tree[node]?.actions || []).find(a => a.action === 'PROLOGUE_BEACON')?.at;
  check('attendant root clears the beacon', actionAt('root') === 'none', actionAt('root'));
  check('attendant describe lights the terminal', actionAt('describe') === 'terminal', actionAt('describe'));

  // ── The gift beat: +1 to every stat (free of XP) + the holocaster ──────────
  const netBefore = await getNetXp(p.id);
  const lp = { ...p, current_zone: Z_LATTICE };
  // Drive it with the bare "holo" to prove that abbreviation matches the holosign
  // (and is not swallowed by the holocaster's handler).
  const interfaced = await useHolosign(['holo'], 'use holo', lp);
  check('use holo (abbrev) matches the holosign', interfaced?.type === 'emote', interfaced?.type);

  const g = await query(
    'SELECT stat_brawn, stat_reflexes, stat_endurance, stat_brains, stat_cool, stat_senses, gifted_stat_points FROM players WHERE id=$1',
    [p.id]
  );
  const row = g.rows[0];
  check('every stat raised by 1', ['brawn', 'reflexes', 'endurance', 'brains', 'cool', 'senses'].every(s => row[`stat_${s}`] === 1), JSON.stringify(row));
  check('six gifted stat points recorded', row.gifted_stat_points === 6, row.gifted_stat_points);

  // The stat gift is off the XP books; the only XP delta is the +1 Architect
  // Interface IP the touch legitimately earns (real skill practice IS XP).
  const netAfter = await getNetXp(p.id);
  check('stat gift is off the books; only +1 IP moves Net XP', netAfter.net === netBefore.net + 1 && netAfter.net === 1801, `${netBefore.net}→${netAfter.net}`);
  check('stat gift is off the books; only +1 IP moves Total XP', netAfter.total === 1801, netAfter.total);

  const inv = await query('SELECT item_id FROM player_inventory WHERE player_id=$1', [p.id]);
  check('holocaster granted', inv.rows.some(r => r.item_id === ITEM_HOLOCASTER));
  check('no tablet granted (removed)', !inv.rows.some(r => r.item_id === 'item_prologue_tablet'));

  // The interface gift also teaches its own skill: a first point of Architect Interface IP.
  const sk = await query('SELECT ip FROM player_skills WHERE player_id=$1 AND skill_id=$2', [p.id, 'architect_interface']);
  check('architect interface IP granted (1)', sk.rows[0]?.ip === 1, JSON.stringify(sk.rows[0]));

  // Second touch is inert — no double gift.
  const again = await useHolosign(['holosign'], 'use holosign', lp);
  check('second holosign touch is a flavour no-op', again?.type === 'emote');
  const g2 = await query('SELECT stat_brawn, gifted_stat_points FROM players WHERE id=$1', [p.id]);
  check("holosign doesn't re-gift stats", g2.rows[0].stat_brawn === 1 && g2.rows[0].gifted_stat_points === 6, JSON.stringify(g2.rows[0]));

  // ── Broadcast door was shut; the holocaster opens it and is consumed ───────
  const g2blocked = await prologueMoveGate({ player: { ...p, current_zone: Z_LATTICE }, to: { id: Z_BROADCAST } });
  check('lattice→broadcast blocked before the holocaster', g2blocked?.block === true);

  const used = await useHolocaster(['holocaster'], 'use holocaster', lp);
  check('use holocaster returns an emote', used?.type === 'emote', used?.type);
  const gone = await query('SELECT 1 FROM player_inventory WHERE player_id=$1 AND item_id=$2', [p.id, ITEM_HOLOCASTER]);
  check('holocaster is consumed on use', gone.rows.length === 0);
  const g2open = await prologueMoveGate({ player: { ...p, current_zone: Z_LATTICE }, to: { id: Z_BROADCAST } });
  check('lattice→broadcast opens after holocaster', g2open === undefined);

  // holocaster with none carried falls through to the builtin.
  const noItem = await useHolocaster(['holocaster'], 'use holocaster', lp);
  check('use holocaster without one falls through', noItem === undefined);

  // ── The vat's naked window ─────────────────────────────────────────────────
  // A first clone is bare from the moment it hits the floor until the gantry
  // dresses it, and the surveillance scan runs on its own tick — so both
  // emergence paths hold `_vatDressing` across that gap. The contract the fix
  // rests on is that equipStarterOutfit is AWAITABLE (its inserts are otherwise
  // fire-and-forget, and clearing the window on return reopens the race) and
  // that there's a grace period after it. Assert both: a future refactor that
  // drops the return value would silently reintroduce booking a brand-new
  // player for indecent exposure while a machine dresses them.
  const gl = await import('../../server/engine/gameLoop.js');
  check('equipStarterOutfit is awaitable', typeof gl.equipStarterOutfit(p.id, 'male')?.then === 'function');
  check('a dress grace window exists', Number(gl.VAT_DRESS_GRACE_MS) > 0, gl.VAT_DRESS_GRACE_MS);
  await query('DELETE FROM player_inventory WHERE player_id=$1', [p.id]).catch(() => {});

  // ── The interface tour: the answer is remembered, the replay is silent ─────
  const declined = await cmdTutorial(['no'], 'tutorial no', p);
  check('tutorial no answers with a hint', declined?.type === 'system');
  check('tutorial no marks the question asked', await isSet(p, F_TOUR_ASKED));
  check("tutorial no doesn't mark the tour taken", !(await isSet(p, F_TOUR_TAKEN)));
  const accepted = await cmdTutorial(['yes'], 'tutorial yes', p);
  check('tutorial yes is silent (the client is already touring)', accepted === null);
  const replay = await cmdTutorial([], 'tutorial', p);
  check('bare tutorial replays silently', replay === null);
  const done = await cmdTutorial(['done'], 'tutorial done', p);
  check('tutorial done closes it out', done?.type === 'system' && (await isSet(p, F_TOUR_TAKEN)));
  flags.push(F_TOUR_ASKED, F_TOUR_TAKEN);

  // ── The spoken tour (the `log` rung) ───────────────────────────────────────
  // The whole point of this walkthrough is that it tells a player who cannot see
  // the room pane that `look` gets them the full description a move does not —
  // so that line existing is the assertion, not a nicety.
  const tourText = [...LOG_TOUR, ...LOG_TABLET_TOUR].join(' ');
  check('the spoken tour teaches `look`', /data-cmd="look"/.test(tourText));
  check('the spoken tour teaches the way back out', /data-cmd="displaymode visual"/.test(tourText));
  check('the spoken tour teaches the typed tablet index', /data-cmd="tablet verbs"/.test(tourText));
  // Every command it hands the player is a command they could have typed — the
  // same rule the workspace HUD is held to. A card offering a dead verb is worse
  // than no card, because this player has no panel to fall back on.
  const { getRegisteredCommands } = await import('../../server/engine/plugins.js');
  const { builtinCommandNames } = await import('../../server/engine/commands/index.js');
  const verbs = new Set([...getRegisteredCommands(), ...builtinCommandNames()]);
  const offered = [...tourText.matchAll(/data-cmd="([^"]+)"/g)].map(m => m[1].split(' ')[0]);
  const dead = offered.filter(v => !verbs.has(v));
  check('every verb the spoken tour offers is registered', dead.length === 0, dead.join(', '));

  // ⚠ THE EXEMPTION WAS THE BUG. The sweep above used to carry a CLIENT_VERBS
  // allow-list holding `accessibility`, which let a card offer it as an ordinary
  // `data-cmd` link and pass — but a `data-cmd` click goes to `sendCmd`, which
  // puts it straight on the socket (client/game/js/main.js handleActionLinkClick
  // → net.js sendCmd), and NOTHING server-side registers `accessibility`. So the
  // one clickable route to the settings that make this rung usable answered
  // `Unknown command`, for exactly the player who has no panel to reach them by
  // instead. Typing it always worked, which is why it went unnoticed.
  //
  // A client verb belongs in a `data-client-cmd` link — the route
  // handleActionLinkClick hands to handleClientCommand before the socket. So
  // instead of exempting them from the sweep, assert they are not in it: a
  // client verb appearing as `data-cmd` is now a failure, not a special case.
  const CLIENT_VERBS = ['accessibility', 'auto'];
  const miscast = CLIENT_VERBS.filter(v => new RegExp(`data-cmd="${v}\\b`).test(tourText));
  check('client verbs are client links, not command links', miscast.length === 0, miscast.join(', '));

  // The settings surface is the reason this rung is usable at all, and it was
  // absent from the tour for months: the player was told how to LEAVE text mode
  // and never how to make text mode work. That omission read to a blind player as
  // "settings doesn't work at all", so its presence is now an assertion.
  check('the spoken tour names the accessibility verb', /data-client-cmd="accessibility"/.test(tourText));

  // The two gaps the log rung had that the visual tour never did. Everything
  // pointing a player at a destination speaks in map language ("the green GPS
  // line", Rusty's "line on your map"), and there is no map drawn at this rung —
  // so the route verbs have to be said. `auto` is the load-bearing one: the
  // walking works here (gps_route is handled identically at every rung), it was
  // simply never named anywhere this player would hear it.
  check('the spoken tour teaches the quest log', /data-cmd="quests"/.test(tourText));
  check('the spoken tour teaches auto-walk', /data-client-cmd="auto"/.test(tourText));
  check('the spoken tour teaches plotting a route', /data-cmd="gps/.test(tourText));

  // At the bottom rung the tour is OURS to speak: `tutorial` must not hand off to
  // a client walkthrough that spotlights panels this player never receives.
  p.displayRung = 'log';
  check('tutorial at the log rung stays silent (spoken, not pushed)', (await cmdTutorial([], 'tutorial', p)) === null);
  check('tutorial tablet at the log rung stays silent', (await cmdTutorial(['tablet'], 'tutorial tablet', p)) === null);
  p.displayRung = undefined;


  // -- The idle nudge -------------------------------------------------------
  // The prods exist for the player who has frozen, so the thing to protect is
  // that they STOP. Three lines per step and then silence; a fourth would be a
  // nag, and an unbounded ladder would be one forever.
  check('every nudge step has exactly three lines',
    Object.values(NUDGES).every(v => Array.isArray(v) && v.length === 3),
    Object.entries(NUDGES).map(([k, v]) => `${k}=${v.length}`).join(' '));
  check('the delay ladder only ever grows',
    NUDGE_DELAYS.every((d, i) => i === 0 || d > NUDGE_DELAYS[i - 1]));
  check("the first prod isn't instant", NUDGE_DELAYS[0] >= 60000);

  // Every beacon the prologue lights must resolve to a step that has lines, or
  // a step ships its shimmer with nothing to say when the player stalls on it.
  for (const [beacon, step] of [
    [['talk', 'chrome attendant'], 'attendant'],
    [['examine', 'MORPHEX 9000 BioSculpt terminal'], 'terminal'],
    [['use', 'uplift amplifier'], 'holosign'],
    [['examine', 'metal chair'], 'chair'],
    [['go', 'north'], 'north'],
    [['take', 'aluminium bat'], 'kit'],
  ]) {
    const got = stepOfBeacon(beacon);
    check(`beacon ${beacon.join(' ')} maps to the ${step} nudges`, got === step && !!NUDGES[got], `got=${got}`);
  }
  check('an unknown beacon nudges nothing', stepOfBeacon(['examine', 'a rock']) === null);

  // Arming: a new step restarts at line 0, the SAME step re-armed keeps its
  // place (a bounced move gate re-lights a beacon, and being told the first
  // thing again is how a hint stops reading as an answer), and a null step
  // leaves no timer behind at all.
  clearNudge(p.id);
  armNudge(p, 'chair');
  check('arming a step registers it', NUDGE_TIMERS.get(p.id)?.step === 'chair');
  NUDGE_TIMERS.get(p.id).line = 2;
  armNudge(p, 'chair');
  check('re-arming the same step keeps its place', NUDGE_TIMERS.get(p.id)?.line === 2);
  armNudge(p, 'north');
  check('a new step starts over', NUDGE_TIMERS.get(p.id)?.line === 0);
  armNudge(p, null);
  check('a null step leaves nothing armed', !NUDGE_TIMERS.has(p.id));
  armNudge(p, 'chair');
  NUDGE_TIMERS.get(p.id).line = 3;
  armNudge(p, 'chair');   // re-arm past the end of the ladder
  check('the ladder retires itself at the end', !NUDGE_TIMERS.has(p.id));
  clearNudge(p.id);
  // ── The Starter Gear bag ───────────────────────────────────────────────────
  // The broadcast opens the cabinet (F_GEAR_READY); `gearbag` tears the bag and grants the kit once, and the
  // reveal steps through it on the typed verbs. The client only shows it.
  {
    const { cmdGearBag, useGearCabinet, GEAR_SHOW, KIT, F_GEAR_READY, F_GEAR_TORN } = _test;
    const { getZoneFurniture } = await import('../../server/engine/world.js');
    const cab = (getZoneFurniture(Z_BROADCAST) || []).find((f) => f.id === 'furniture_broadcast_cabinet');
    check('the Broadcast has the starter gear cabinet', !!cab && cab.flags?.prologue_gearbag === true);
    const gp = { ...p, current_zone: Z_BROADCAST };
    const shut = await cmdGearBag([], 'gearbag', gp, () => {});
    check('the bag cannot be opened before the cabinet is', shut?.type === 'error');
    check('use cabinet before it opens is refused', /shut/.test((await useGearCabinet(['cabinet'], '', gp))?.message || ''));
    await setFlag('player', F_GEAR_READY, 'true', gp);
    const away = await cmdGearBag([], 'gearbag', { ...p, current_zone: Z_LATTICE }, () => {});
    check('the bag only opens in the Broadcast', away?.type === 'error');
    const open = await useGearCabinet(['cabinet'], '', gp);
    check('use cabinet tears the bag', open?.type === 'gearbag_open' && open.items.length === KIT.length && open.i === 0);
    check('every piece names a 3D model', open.items.every((it) => typeof it.model === 'string' && it.name));
    check('the bat and the helmet can be equipped', open.items.filter((it) => it.equip).map((it) => it.name).join() === 'aluminum bat,leather helmet');
    check('the tear raises its flag', await isSet(gp, F_GEAR_TORN));
    const { rows } = await query('SELECT item_id, quantity FROM player_inventory WHERE player_id=$1', [p.id]);
    check('the whole kit is in the pack', KIT.every((k) => rows.some((r) => r.item_id === k.id && Number(r.quantity) === k.qty)), rows.map((r) => r.item_id).join());
    const again = await cmdGearBag(['open'], 'gearbag open', gp, () => {});
    const { rows: rows2 } = await query('SELECT count(*)::int AS n FROM player_inventory WHERE player_id=$1', [p.id]);
    check('opening it again shows the same reveal and grants nothing', again?.type === 'gearbag_open' && rows2[0].n === rows.length);
    const step = await cmdGearBag(['equip'], 'gearbag equip', gp, () => {});
    check('equip moves the reveal on', step?.type === 'gearbag_step' && step.i === 1 && !step.done);
    const noEquip = await cmdGearBag(['next'], 'gearbag next', gp, () => {});
    check('next moves the reveal on', noEquip?.i === 2);
    check('equip refuses a piece that cannot be worn', (await cmdGearBag(['equip'], '', gp, () => {}))?.type === 'error');
    const fin = await cmdGearBag(['finish'], 'gearbag finish', gp, () => {});
    check('finish ends the reveal', fin?.done === true && !GEAR_SHOW.has(p.id));
    check('an empty bag says so', /empty/.test((await cmdGearBag([], 'gearbag', gp, () => {}))?.message || ''));
    check('the cabinet beacon nudges as the kit step', stepOfBeacon(['use', 'gear pod']) === 'kit');
    for (const fl of [F_GEAR_READY, F_GEAR_TORN]) await clearFlag('player', fl, p).catch(() => {});
  }

  // ── The attendant waits ─────────────────────────────────────────────────────
  {
    const { attendantTalk, attendantFollows, armRemark, REMARK_TIMERS, PATIENT_STEPS, Z_COLLAPSE } = _test;
    const att = getNpc('npc_attendant_inbetween');
    check('he opens his own tree in the In Between', (await attendantTalk({ player: { ...p, current_zone: Z_INBETWEEN }, npc: att })) === undefined);
    const onward = await attendantTalk({ player: { ...p, current_zone: Z_LATTICE }, npc: att });
    check('past it he talks, without the tree that puts the shimmer out', onward?.type === 'dialogue' && onward.node === 'onward' && onward.parley === true, JSON.stringify(onward));
    check('…in the Collapse too, before the head has spoken', (await attendantTalk({ player: { ...p, current_zone: Z_COLLAPSE }, npc: att }))?.node === 'onward');
    check('nobody else is claimed', (await attendantTalk({ player: { ...p, current_zone: Z_LATTICE }, npc: { id: 'npc_someone' } })) === undefined);
    // your own copy of him walks with you, so talk, say and the panel's box find him in every intro room
    const wp = { id: `prologue_walk_${process.pid}`, handle: 'Walker' };
    const home = enterInstance(wp, Z_INBETWEEN), mineAtt = copyId('npc_attendant_inbetween', wp.id);
    check('your copy of him starts in your In Between', getZoneNpcs(home).some((n) => n.id === mineAtt));
    for (const z of [Z_LATTICE, Z_BROADCAST, Z_COLLAPSE]) {
      const here = copyId(z, wp.id);
      attendantFollows(wp, here);
      check(`he walks with you into ${z}`, getZoneNpcs(here).some((n) => n.id === mineAtt) && !getZoneNpcs(home).some((n) => n.id === mineAtt));
    }
    attendantFollows(wp, Z_CLONEVAT);
    check('he stays behind when you leave the intro', getNpc(mineAtt)?.zone_id === copyId(Z_COLLAPSE, wp.id));
    dropInstances(wp.id);
    for (const st of PATIENT_STEPS) { armRemark(p, st); check(`no nagging on the ${st} step`, !REMARK_TIMERS.has(p.id)); }
    armRemark(p, 'terminal'); check('the terminal step still nudges', REMARK_TIMERS.has(p.id)); armRemark(p, null);
  }

  // ── skipintro: straight out to the Clone Facility, on a local server only ──
  {
    const { cmdSkipIntro, skipIntroAllowed, F_OUT, F_TABLET, KIT } = _test;
    const { removePlayerFromZone, addPlayerToZone } = await import('../../server/engine/world.js');
    const sid = `prologue_skip_${process.pid}`;
    const wipe = async () => {
      for (const t of ['player_inventory', 'player_flags', 'player_skills']) await query(`DELETE FROM ${t} WHERE player_id=$1`, [sid]).catch(() => {});
      await query('DELETE FROM players WHERE id=$1', [sid]).catch(() => {});
    };
    await wipe();
    await query("INSERT INTO players (id, username, handle, password_hash, current_zone) VALUES ($1,$1,$2,'x',$3)", [sid, `Skip${process.pid}`, Z_INBETWEEN]);
    const sp = { id: sid, handle: `Skip${process.pid}`, biological_sex: 'male', stat_brawn: 0, stat_reflexes: 0, stat_endurance: 0, stat_brains: 0, stat_cool: 0, stat_senses: 0, hp: 10, hp_max: 10 };
    sp.current_zone = enterInstance(sp, Z_INBETWEEN);
    addPlayerToZone(sid, sp.current_zone);
    const from = sp.current_zone;
    try {
      const r = await cmdSkipIntro([], 'skipintro', sp, () => {});
      if (!skipIntroAllowed()) {
        check('skipintro: refused off a local server', r?.type === 'error' && sp.current_zone === from);
      } else {
        check('skipintro: moves you to the Clone Facility', r?.type === 'move' && r.zone === Z_CLONEVAT && sp.current_zone === Z_CLONEVAT, JSON.stringify(r?.zone));
        const { rows: [row] } = await query('SELECT current_zone, stat_brawn FROM players WHERE id=$1', [sid]);
        check('skipintro: the row says so too', row?.current_zone === Z_CLONEVAT);
        check("skipintro: you get the lattice's +1s", row?.stat_brawn === 1 && sp.stat_brawn === 1);
        const flagsSet = await Promise.all([F_OUT, F_TABLET, F_TOUR_ASKED].map((f) => isSet(sp, f)));
        check('skipintro: out, tablet issued, tour asked', flagsSet.every(Boolean), JSON.stringify(flagsSet));
        const { rows: inv } = await query('SELECT item_id FROM player_inventory WHERE player_id=$1', [sid]);
        const ids = new Set(inv.map((x) => x.item_id));
        check('skipintro: the starter kit is in your pack', KIT.every((k) => ids.has(k.id)), [...ids].join(','));
        check('skipintro: no X-90 left over', !ids.has(ITEM_HOLOCASTER));
        await new Promise((res) => setTimeout(res, 5));
        check("skipintro: the intro's instance is dropped", !getZone(from));
        const again = await cmdSkipIntro([], 'skipintro', sp, () => {});
        check('skipintro: a second time says you are already out', again?.type === 'system' && /already/.test(again.message));
        const { rows: [n] } = await query('SELECT COUNT(*)::int AS n FROM player_inventory WHERE player_id=$1 AND item_id=$2', [sid, KIT[0].id]);
        check('skipintro: a second time grants nothing', n?.n === 1);
      }
    } finally {
      removePlayerFromZone(sid, sp.current_zone);
      dropInstances(sid);
      await wipe();
    }
  }

  // ── Cleanup ────────────────────────────────────────────────────────────────
  for (const f of flags) await clearFlag('player', f, p).catch(() => {});
  await cleanup();
}
