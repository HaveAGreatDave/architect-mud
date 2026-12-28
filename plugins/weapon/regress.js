// Weapon plugin regression — the admin `kamehameha` verb's routing + role gate,
// plus the combat-upgrade surface: stances, your turn's choice (pow/dodge/brace), the order of blows, and the
// contested-flee move gate.
// (The core attack/kill/corpse mechanics are exercised by the main dispatch suite
// in tests/regress.js; this guards the verbs this plugin owns.)
import { getRegisteredMoveGates } from '../../server/engine/movement-gates.js';
import { getStance, swingInterval, STANCES, isDodging, isBracing, spendSwingStamina, nextAct, setNextAct, clearNextAct, countBlow, heavyNext, armBrace, armDodge, takeOpening } from '../../server/engine/stance.js';
import { setCooldown, isOnCooldown, getCooldownRemaining, hasPowerQueued, toughestAttacker, applyStrikeToEnemy, takeBeatAct, enemyBlowWait, beatTape, beatHeldMs, clearCooldown, pvpLead, pvpPhase, pvpHeldMs, enemyAttackPlayer } from '../../server/engine/combat.js';
import { foeSlotAt, BEAT_GAP_MS } from '../../client/shared/fight-beat.js';
import { applyEffect, tickMobEffects, mobStatusLabels, mobSupportsEffect } from '../../server/engine/effects.js';
import { world, removeEnemyInstance, getZone, setLivePlayer, removeLivePlayer } from '../../server/engine/world.js';
import { query } from '../../server/models/db.js';

export default async function regress({ run, check, getPlayer }) {
  // Typed with the `@` admin sigil (stripped by the dispatcher). Non-admins get
  // the generic unknown-command reply — the verb stays hidden.
  const denied = await run('@kamehameha');
  check('kamehameha denied for non-admin', /Unknown command/.test(denied?.message || ''), denied?.message);

  // An admin passes the gate (the outcome is a blast or an empty-room notice,
  // never the unknown-command reply).
  const p = getPlayer();
  const prevRole = p.role;
  p.role = 'admin';
  const fired = await run('@kamehameha');
  check('@kamehameha runs for admin', !/Unknown command/.test(fired?.message || ''), fired?.message);
  p.role = prevRole;

  // seppuku is unrestricted (any player, any role) — not exercised end-to-end here
  // since firing it would run the fake test player through the real death/respawn
  // path and disturb every plugin suite that runs after this one in layer 3.

  // ── Stances ────────────────────────────────────────────────────────────────
  // Reset the ledger between assertions: cooldowns are process-global and the
  // suite would otherwise trip over its own 60s stance lock.
  const clearCd = (action) => setCooldown(p.id, action, 0);

  clearCd('stance');
  const cautious = await run('fight cau');           // prefix match
  check('fight sets stance by prefix', getStance(p) === 'cautious', `${getStance(p)} / ${cautious?.message}`);
  check('stance line carries player_update', cautious?.player_update?.combat_stance === 'cautious', JSON.stringify(cautious?.player_update));

  // The 60s lock applies to EVERY change, including back to normal.
  const locked = await run('fight normal');
  check('stance change locked by cooldown', locked?.type === 'error' && /locked into/i.test(locked.message || ''), locked?.message);
  check('stance unchanged while locked', getStance(p) === 'cautious', getStance(p));

  const bogus = await run('fight sideways');
  check('unknown stance rejected', bogus?.type === 'error' && /No such stance/.test(bogus.message || ''), bogus?.message);

  // Swing interval is the flat ms delta off the 5000 base, per stance.
  const expected = { berserk: 4000, aggressive: 4500, normal: 5000, cautious: 5500, pacifist: 6000 };
  // Rested: a suite before this one walks the void, and in a storm that leaves the player winded, which slows a swing.
  p.stamina = p.stamina_max = 100;
  let intervalsOk = true, intervalDetail = '';
  for (const [id, ms] of Object.entries(expected)) {
    p.combat_stance = id;
    if (swingInterval(p) !== ms) { intervalsOk = false; intervalDetail += `${id}=${swingInterval(p)}!=${ms} `; }
  }
  check('stance swing intervals', intervalsOk, intervalDetail);
  // Stamina: berserk costs most, pacifist gives a little back, and a winded swing is slower.
  p.stamina_max = 100;
  p.combat_stance = 'berserk'; p.stamina = 50; spendSwingStamina(p);
  check('berserk swing costs 6 stamina', p.stamina === 44, String(p.stamina));
  p.combat_stance = 'pacifist'; spendSwingStamina(p);
  check('pacifist swing gives 1 back', p.stamina === 45, String(p.stamina));
  p.combat_stance = 'normal'; p.stamina = 0;
  check('empty stamina swings 50% slower', swingInterval(p) === 7500, String(swingInterval(p)));
  p.stamina = 100;
  {
    const { takeInFight, isOnCooldown, getCooldownRemaining } = await import('../../server/engine/combat.js');
    const was = p.combatTargetId; p.combatTargetId = 'regress_foe';
    clearCd('use_item'); clearCd('attack');
    const first = takeInFight(p);
    check('taking something mid-fight is allowed once', first === null, JSON.stringify(first));
    check('...and costs the swing', isOnCooldown(p.id, 'attack') && getCooldownRemaining(p.id, 'attack') > 4000, String(getCooldownRemaining(p.id, 'attack')));
    const second = takeInFight(p);
    check('a second take inside 12s is refused', second?.type === 'error' && /only just taken/.test(second.message || ''), JSON.stringify(second));
    p.combatTargetId = was; clearCd('use_item'); clearCd('attack');
  }
  check('every stance has a modifier row', Object.keys(expected).every(id => STANCES[id]), Object.keys(STANCES).join(','));

  // ── pow / dodge ────────────────────────────────────────────────────────────
  p.combat_stance = 'pacifist';
  clearCd('combat_move'); clearCd('attack');
  const powPacifist = await run('pow');
  check('pow refused in pacifist', powPacifist?.type === 'error' && /pacifist/i.test(powPacifist.message || ''), powPacifist?.message);

  p.combat_stance = 'berserk';
  clearCd('combat_move'); clearCd('attack');
  const dodgeBerserk = await run('dodge');
  check('dodge refused in berserk', dodgeBerserk?.type === 'error' && /too far gone/i.test(dodgeBerserk.message || ''), dodgeBerserk?.message);

  // ── Your turn: the action slot (docs/proposals/fight-timeline.md) ──────────
  // pow / dodge / brace CHOOSE what your next beat does; the beat (combat.js takeBeatAct) spends it.
  p.combat_stance = 'normal';
  p._powQueued = false; clearNextAct(p);       // nothing carried in from an earlier suite
  p.combatTargetId = 'regress_fake_target';
  clearCd('combat_move');
  setCooldown(p.id, 'attack', 3000);            // mid-cycle, as during auto-attack
  const powMid = await run('pow');
  check('pow mid-cycle is a choice: the reply is the tape', powMid?.type === 'fight_beat' && powMid.chose === 'pow', `${powMid?.type} ${powMid?.chose}`);
  check('pow is in the slot', nextAct(p) === 'pow', nextAct(p));
  check('choosing leaves the cycle alone', getCooldownRemaining(p.id, 'attack') <= 3000, `${getCooldownRemaining(p.id, 'attack')}ms`);
  check('choosing arms nothing yet', !hasPowerQueued(p), 'flag armed early');
  // the beat: set for it, so a power swing, and pow stays chosen
  clearCd('attack');
  let beat = takeBeatAct(p);
  check('the beat with pow chosen swings', beat.swing === true, JSON.stringify(beat));
  check('...a power swing (flag armed for the beat)', p._powQueued === 'beat', String(p._powQueued));
  check('...and pow stays chosen (it repeats)', nextAct(p) === 'pow', nextAct(p));
  // the next beat inside the 10 s window: a plain swing, still pow chosen
  p._powQueued = false;
  beat = takeBeatAct(p);
  check('pow not set yet: a plain swing', beat.swing === true && !p._powQueued, `${JSON.stringify(beat)} ${p._powQueued}`);
  check('...pow still chosen', nextAct(p) === 'pow', nextAct(p));

  // `attack` puts the slot back
  clearCd('combat_move'); clearCd('attack');
  setNextAct(p, 'attack');
  check('attack is the default act', nextAct(p) === 'attack');
  clearNextAct(p);
  check('a cleared slot reads attack', nextAct(p) === 'attack');

  p._powQueued = false;
  p.combatTargetId = null;
  clearCd('combat_move'); clearCd('attack');

  const powNoTarget = await run('pow');
  check('pow with no target is refused', powNoTarget?.type === 'error' && /Power attack what/.test(powNoTarget.message || ''), powNoTarget?.message);
  check('...and chooses nothing', nextAct(p) === 'attack', nextAct(p));

  // dodge off the beat (no swing running, out of a fight): your beat is now
  clearCd('combat_move'); clearCd('attack');
  const dodged = await run('dodge');
  check('dodge off the beat opens the window at once', dodged?.type === 'combat' && dodged.act === 'dodge' && isDodging(p), `${dodged?.type} dodging=${isDodging(p)}`);
  check('...the beat went on it (a cycle with no swing)', isOnCooldown(p.id, 'attack'), 'attack cooldown not set');
  check('...and the slot is back on attack', nextAct(p) === 'attack', nextAct(p));
  const powAfterDodge = await run('brace');
  check('brace shares the dodge window', powAfterDodge?.type === 'error' && /not set for it yet/i.test(powAfterDodge.message || ''), powAfterDodge?.message);
  const dodgeAgain = await run('dodge');
  check("dodge can't be re-armed inside the window", dodgeAgain?.type === 'error', dodgeAgain?.message);

  // dodge chosen mid-fight: it waits for the beat, takes it, and falls back to attack
  p._dodgeUntil = 0;
  p.combatTargetId = 'regress_fake_target';
  clearCd('combat_move');
  setCooldown(p.id, 'attack', 3000);
  const braceMid = await run('brace');
  check('brace mid-cycle is a choice', braceMid?.type === 'fight_beat' && braceMid.chose === 'brace' && !isBracing(p), `${braceMid?.type} bracing=${isBracing(p)}`);
  clearCd('attack');
  beat = takeBeatAct(p);
  check('the beat with brace chosen does not swing', beat.swing === false && beat.reply?.act === 'brace', JSON.stringify(beat));
  check('...the brace is up', isBracing(p) && !isDodging(p), `bracing=${isBracing(p)}`);
  check('...and it falls back to attack', nextAct(p) === 'attack', nextAct(p));
  // a dodge chosen but not set by its beat swings plainly instead, and falls back
  p._braceUntil = 0;
  setNextAct(p, 'dodge');
  clearCd('attack');                             // combat_move still running from the brace
  beat = takeBeatAct(p);
  check('a guard not set by its beat: a plain swing', beat.swing === true && !isDodging(p), JSON.stringify(beat));
  check('...and back to attack', nextAct(p) === 'attack', nextAct(p));

  p._dodgeUntil = 0; p._braceUntil = 0;
  p.combatTargetId = null;
  clearNextAct(p);
  clearCd('combat_move'); clearCd('attack');

  // ── The order of blows (combat.js enemyBlowWait) ───────────────────────────
  // Your cycle sets the order: the one on you acts at its midpoint, never on its own clock; one slot a cycle, to the
  // most overdue; nothing lands inside the gap after a blow on you.
  {
    const ids = [`regress_beat_a_${process.pid}`, `regress_beat_b_${process.pid}`];
    const zone = world.zones.get(p.current_zone);
    try {
      const now = Date.now();
      for (const [i, id] of ids.entries()) {
        world.enemies.set(id, { instanceId: id, templateId: 'regress_beat_mob', name: `beat dummy ${i}`, zoneId: p.current_zone,
          hp: 10, hp_max: 10, hit: 1, dodge: 1, targetId: p.id, lastAttack: now - 6000 - i * 2000, behavior: 'passive' });
        zone?.enemies.add(id);
      }
      const [a, b] = ids.map((id) => world.enemies.get(id));
      p._beatSlot = null; p._lastBlowOnAt = 0;
      setCooldown(p.id, 'attack', 5000);         // your beat just now: a 5 s cycle
      const slotAt = foeSlotAt(Date.now(), 5000);
      check('far from the slot, nobody swings', enemyBlowWait(a, p) === null && enemyBlowWait(b, p) === null);
      // a tick inside the slot's window decides it
      const t = slotAt - 500;
      const wa = enemyBlowWait(a, p, t), wb = enemyBlowWait(b, p, t);
      check('one slot a cycle: exactly one takes it', (wa ? 1 : 0) + (wb ? 1 : 0) === 1, `${JSON.stringify(wa)} ${JSON.stringify(wb)}`);
      check('...the most overdue', !!wb && !wa, `a=${JSON.stringify(wa)} b=${JSON.stringify(wb)}`);
      check('...landing on the midpoint, timed to the ms', wb && Math.abs(wb.wait - 500) <= 1, JSON.stringify(wb));
      const tape = beatTape(p, t);
      check('the tape names the one swinging next', tape.foes[0]?.id === b.instanceId && tape.foes[0].intent === 'swing' && tape.foes[0].at === wb?.slot?.at, JSON.stringify(tape.foes));
      check('...and the other waits', tape.foes.find((f) => f.id === a.instanceId)?.intent === 'wait', JSON.stringify(tape.foes));
      // a blow on you holds your own beat for the gap
      p._lastBlowOnAt = Date.now();
      clearCooldown(p.id, 'attack');
      check('your beat waits out the gap after a blow on you', beatHeldMs(p) > BEAT_GAP_MS - 100, String(beatHeldMs(p)));
      // off the beat (no cycle): its own clock, clear of the last blow on you
      p._lastBlowOnAt = 0;
      check('off the beat, a ready enemy swings now', enemyBlowWait(a, p)?.wait === 0, JSON.stringify(enemyBlowWait(a, p)));
      p._lastBlowOnAt = Date.now();
      check('...but never inside the gap after a blow on you', enemyBlowWait(a, p) === null);
    } finally {
      for (const id of ids) removeEnemyInstance(id);
      p._beatSlot = null; p._lastBlowOnAt = 0;
      clearCooldown(p.id, 'attack');
    }
  }

  // ── Heavy blows, and what Dodge and Brace are for (stance.js heavyNext) ──────
  // Every third blow a foe takes is heavy, on the tape a turn ahead; a brace staggers it (it loses its next turn), and
  // a blow a dodge makes miss leaves a counter. Driven off the beat, through enemyAttackPlayer itself.
  {
    const id = `regress_heavy_${process.pid}`;
    const zone = world.zones.get(p.current_zone);
    try {
      const fresh = { instanceId: id, flags: {} };
      const seen = [];
      for (let i = 0; i < 6; i++) seen.push(countBlow(fresh));
      check('every third blow is heavy, never the first', !seen[0] && seen.filter(Boolean).length === 2 && seen.indexOf(true) <= 2, JSON.stringify(seen));
      check('flags.heavy_every 0: never heavy', !heavyNext({ instanceId: id, flags: { heavy_every: 0 }, _blowN: 2 }));
      world.enemies.set(id, { instanceId: id, templateId: 'regress_heavy_mob', name: 'heavy dummy', zoneId: p.current_zone,
        hp: 10, hp_max: 10, hit: 60, dodge: 1, targetId: p.id, lastAttack: Date.now() - 20000, behavior: 'passive', flags: { heavy_every: 2 }, _blowN: 1 });
      zone?.enemies.add(id);
      const e = world.enemies.get(id);
      p._beatSlot = null; p._lastBlowOnAt = 0; clearCooldown(p.id, 'attack');
      check('the tape shows its next blow as heavy', beatTape(p).foes.find((f) => f.id === id)?.intent === 'heavy', JSON.stringify(beatTape(p).foes));
      armBrace(p);
      const r = await enemyAttackPlayer(e, p);
      check('a heavy blow on a brace lands heavy and staggers it', r?.hit === true && r.heavy === true && r.staggered === true, JSON.stringify(r && { hit: r.hit, heavy: r.heavy, staggered: r.staggered }));
      check('...it loses its next turn', (e._dazedUntil || 0) > Date.now() + swingInterval(p) && beatTape(p).foes.find((f) => f.id === id)?.intent === 'dazed', String((e._dazedUntil || 0) - Date.now()));
      check('...and its count moved on: the next is plain', !heavyNext(e));
      // a dodge that makes it miss: the opening, and the counter it leaves
      e._dazedUntil = 0; e.hit = -60; e._blowN = 1; e.lastAttack = Date.now() - 20000;
      p._lastBlowOnAt = 0; p._opening = null;
      armDodge(p);
      const m = await enemyAttackPlayer(e, p);
      check('a blow a dodge makes miss leaves an opening', m?.hit === false && m.opening === true && m.heavy === true, JSON.stringify(m && { hit: m.hit, opening: m.opening, heavy: m.heavy }));
      const o = takeOpening(p);
      check('...a heavy one\'s counter is the bigger one, spent once', o?.heavy === true && o.k > 1.5 && takeOpening(p) === null, JSON.stringify(o));
    } finally {
      removeEnemyInstance(id);
      p._beatSlot = null; p._lastBlowOnAt = 0; p._opening = null; p._dodgeUntil = 0; p._braceUntil = 0;
      clearCooldown(p.id, 'attack');
    }
  }

  // ── An NPC fighting you takes the same slot (combat.js foesOn) ───────────────
  {
    const eid = `regress_beat_e_${process.pid}`, nid = `regress_beat_npc_${process.pid}`;
    const zone = world.zones.get(p.current_zone);
    try {
      const now = Date.now();
      world.enemies.set(eid, { instanceId: eid, templateId: 'regress_beat_mob', name: 'beat dummy', zoneId: p.current_zone,
        hp: 10, hp_max: 10, hit: 1, dodge: 1, targetId: p.id, lastAttack: now - 6000, behavior: 'passive' });
      zone?.enemies.add(eid);
      world.npcs.set(nid, { id: nid, name: 'Regress Brawler', zone_id: p.current_zone, flags: {}, hp: 12, hp_max: 20,
        _combatTargetId: p.id, _lastAttack: now - 9000 });
      zone?.npcs.add(nid);
      p._beatSlot = null; p._lastBlowOnAt = 0;
      setCooldown(p.id, 'attack', 5000);
      const t = foeSlotAt(Date.now(), 5000) - 500;
      const e = world.enemies.get(eid), n = world.npcs.get(nid);
      const we = enemyBlowWait(e, p, t), wn = enemyBlowWait(n, p, t);
      check('an NPC on you shares the one slot with an enemy', (we ? 1 : 0) + (wn ? 1 : 0) === 1, `${JSON.stringify(we)} ${JSON.stringify(wn)}`);
      check('...the more overdue NPC takes it', !!wn && !we, `e=${JSON.stringify(we)} n=${JSON.stringify(wn)}`);
      const r = beatTape(p, t).foes.find((f) => f.id === nid);
      check('the tape carries the NPC, marked a person, with its health', r?.np === 1 && r.intent === 'swing' && r.hp === 12 && r.hm === 20, JSON.stringify(r));
      check('...and the enemy waits', beatTape(p, t).foes.find((f) => f.id === eid)?.intent === 'wait');
    } finally {
      removeEnemyInstance(eid);
      world.npcs.delete(nid); zone?.npcs.delete(nid);
      p._beatSlot = null; p._lastBlowOnAt = 0;
      clearCooldown(p.id, 'attack');
    }
  }

  // ── PvP on the beat (combat.js pvpHeldMs) ───────────────────────────────────
  // The first to swing leads; the other's blows land at the midpoint of the leader's cycle, one a cycle; the tape
  // shows each the other's next act as a plain swing, heavy or guard.
  {
    const q = { id: `regress_pvp_${process.pid}`, handle: 'Regress Rival', current_zone: p.current_zone, hp: 30, hp_max: 40 };
    const was = p.pvpTargetId;
    try {
      setLivePlayer(q.id, q);
      p.pvpTargetId = q.id; q.pvpTargetId = p.id;
      p._lastBlowOnAt = 0; q._lastBlowOnAt = 0;
      check('no order before the first blow', pvpPhase(p, q) === null);
      pvpLead(p, q);
      setCooldown(p.id, 'attack', 5000);        // p swung just now: p leads
      check('the first to swing leads, for both', pvpPhase(p, q)?.lead === p.id && pvpPhase(q, p)?.lead === p.id);
      check('the leader is held only by their own beat', Math.abs(pvpHeldMs(p, q) - beatHeldMs(p)) <= 1, `${pvpHeldMs(p, q)} ${beatHeldMs(p)}`);
      const mid = foeSlotAt(Date.now(), 5000) - Date.now();
      check('the follower lands at the midpoint of the leader cycle', Math.abs(pvpHeldMs(q, p) - mid) <= 20, `${pvpHeldMs(q, p)} vs ${mid}`);
      // the follower already swung on this midpoint: the next is a cycle on
      const t0 = Date.now(), atMid = t0 + mid;
      check('...and one blow a cycle: having taken this midpoint, the follower waits for the next', pvpHeldMs(q, p, t0, atMid) >= mid + 5000 - 20, String(pvpHeldMs(q, p, t0, atMid)));
      setNextAct(q, 'pow');
      const tape = beatTape(p);
      const r = tape.foes.find((f) => f.pc);
      check('the tape has the other player on it', r?.name === 'Regress Rival' && r.on === 1 && r.hp === 30 && r.hm === 40, JSON.stringify(r));
      check('...their heavy swing shown as heavy, no part', r?.intent === 'heavy' && !('part' in r), JSON.stringify(r));
      setNextAct(q, 'brace');
      check('...a guard as guard', beatTape(p).foes.find((f) => f.pc)?.intent === 'guard');
      check('...and your own blow timed as the leader', Math.abs(tape.you.at - Date.now() - beatHeldMs(p)) <= 30, `${tape.you.at - Date.now()} ${beatHeldMs(p)}`);
      q.pvpTargetId = null;
      check('the order ends when either stops', pvpPhase(p, q) === null);
    } finally {
      removeLivePlayer(q.id);
      p.pvpTargetId = was ?? null; p._pvpPhase = null; p._lastBlowOnAt = 0;
      clearNextAct(q);
      clearCooldown(p.id, 'attack'); clearCooldown(q.id, 'attack');
    }
  }

  // ── Contested flee ─────────────────────────────────────────────────────────
  check('flee move gate registered', getRegisteredMoveGates().includes('weapon:flee'), getRegisteredMoveGates().join(','));

  // Nobody attacking → no attacker, so movement stays free.
  p._fleeIntent = null;
  check('no attacker means free movement', toughestAttacker(p) === null, JSON.stringify(toughestAttacker(p)));

  // Plant an enemy that has locked onto us; the gate must now see an attacker.
  const instanceId = `regress_flee_${process.pid}`;
  let planted = false;
  try {
    // No public spawn-by-hand API (spawnEnemySync needs a real template row), so
    // the instance goes straight into the world maps — the same two structures
    // spawnEnemySync writes. removeEnemyInstance tears both down.
    world.enemies.set(instanceId, {
      instanceId,
      templateId: 'regress_flee_mob',
      name: 'a regression dummy',
      zoneId: p.current_zone,
      hp: 10, hp_max: 10, hit: 3, dodge: 1,
      targetId: p.id,
      lastAttack: Date.now(),
      behavior: 'passive',
    });
    world.zones.get(p.current_zone)?.enemies.add(instanceId);
    planted = true;
    const attacker = toughestAttacker(p);
    check('an enemy targeting you is an attacker', attacker?.hit === 3, JSON.stringify(attacker));

    // On attack cooldown, the gate defers: the move is blocked silently and an
    // intent is armed for the gameLoop to retry.
    //
    // The direction must be a REAL exit of whatever zone the harness picked — it
    // only guarantees *some* passable exit, not a northerly one. Hardcoding
    // `north` made this fixture pass or fail on world content: a zone without one
    // rejects the move before any move gate is consulted, which left the block
    // check passing for the wrong reason and the intent check failing.
    setCooldown(p.id, 'attack', 60000);
    const zoneBefore = p.current_zone;
    const dir = Object.keys(getZone(zoneBefore)?.exits || {})[0];
    check('the harness zone has an exit to flee toward', !!dir, `${zoneBefore} exits: ${JSON.stringify(getZone(zoneBefore)?.exits)}`);
    await run(dir);
    check('move blocked while under attack', p.current_zone === zoneBefore, `${zoneBefore} -(${dir})-> ${p.current_zone}`);
    check('flee intent armed', !!p._fleeIntent, JSON.stringify(p._fleeIntent));

    // `stop` abandons the attempt rather than leaving the loop retrying it.
    await run('stop');
    check('stop clears the flee intent', !p._fleeIntent, JSON.stringify(p._fleeIntent));
  } finally {
    if (planted) removeEnemyInstance(instanceId);
    p._fleeIntent = null;
    p.combat_stance = 'normal';
    clearCd('attack'); clearCd('combat_move'); clearCd('stance');
  }

  // ── Status effects on a mob ────────────────────────────────────────────────
  // A weapon's `status_chance` reached players only until now: `burning` on a
  // rust hound sat in its status list doing nothing. These guard the seam that
  // opened it — the registry's opt-in, the intent shape, and the fact that a mob
  // still refuses every player-only effect.
  {
    const mobId = `regress_burn_${process.pid}`;
    let mobPlanted = false;
    try {
      // Only two effects have declared themselves mob-capable. Anything else must
      // stay refused, or we are back to statuses that count down and do nothing.
      check('burning is mob-capable', mobSupportsEffect('burning'));
      check('bleeding is mob-capable', mobSupportsEffect('bleeding'));
      check('food_poisoning is NOT mob-capable', !mobSupportsEffect('food_poisoning'));
      check('rested is NOT mob-capable', !mobSupportsEffect('rested'));

      world.enemies.set(mobId, {
        instanceId: mobId,
        templateId: 'regress_burn_mob',
        name: 'a smouldering dummy',
        zoneId: p.current_zone,
        hp: 40, hp_max: 40, hit: 3, dodge: 1,
        body_parts: [], loot_table: [],
        statuses: [],
        behavior: 'passive',
      });
      world.zones.get(p.current_zone)?.enemies.add(mobId);
      mobPlanted = true;
      const mob = world.enemies.get(mobId);

      applyEffect(mob, 'burning', 5, { source: p.id });
      check('an enemy carries the effect', mob.statuses.some(s => s.name === 'burning'), JSON.stringify(mob.statuses));
      check('…and remembers who lit it', mob.statuses[0].source === p.id, mob.statuses[0].source);
      check('…and says so on the Hostiles line', mobStatusLabels(mob).includes('Burning'), JSON.stringify(mobStatusLabels(mob)));

      // The tick returns an INTENT and applies nothing itself — the whole reason
      // the split exists is that only applyStrikeToEnemy may move a mob's HP.
      const hpBefore = mob.hp;
      const [intent] = tickMobEffects(mob);
      check('the tick yields an intent', intent?.effect === 'burning', JSON.stringify(intent));
      check('…typed as fire, so soak applies', intent.damageType === 'fire', intent.damageType);
      check('…and applies no damage by itself', mob.hp === hpBefore, `${hpBefore} -> ${mob.hp}`);
      check('…the first beat is spoken', intent.speak === true);
      check('…and the duration burned down', mob.statuses[0].duration === 4, mob.statuses[0].duration);

      // Second beat is silent — the anti-spam cadence, which is the only thing
      // standing between a 20-second burn and 20 identical lines.
      const [second] = tickMobEffects(mob);
      check("the second beat isn't spoken", second.speak === false);

      // …and the strike path is what actually hurts it.
      const struck = await applyStrikeToEnemy(p, mob, intent);
      check('the intent routed through the strike path lands', struck?.damage >= 1, JSON.stringify(struck));
      check('…and the mob is down that much HP', mob.hp === hpBefore - struck.damage, `${hpBefore} -> ${mob.hp}`);

      // A player-only effect must not stick to a mob even if something hands it
      // over directly — the guard lives in rollWeaponStatus, but the label pass
      // is the backstop that stops it ever being ADVERTISED.
      applyEffect(mob, 'food_poisoning', 5);
      check('a player-only effect is never shown on a mob', !mobStatusLabels(mob).includes('Food poisoning'), JSON.stringify(mobStatusLabels(mob)));
      check("…and isn't ticked either", tickMobEffects(mob).every(i => i.effect !== 'food_poisoning'));

      // Expiry: an effect that has run out leaves the list rather than lingering.
      mob.statuses = [];
      applyEffect(mob, 'bleeding', 1);
      tickMobEffects(mob);
      check('an expired effect clears itself', !mob.statuses.some(s => s.name === 'bleeding'), JSON.stringify(mob.statuses));
    } finally {
      if (mobPlanted) removeEnemyInstance(mobId);
    }
  }

  // ── Ammunition & arc chain, as authored ────────────────────────────────────
  // Both are content-driven: the mechanism is generic and the only thing that
  // makes a weapon spend rounds or throw an arc is what the item file says. So
  // what is worth guarding is that the authored numbers are SANE — a typo here
  // is a weapon that fires forever, or one that arcs forever.
  {
    const { rows } = await query(
      `SELECT id, name, tags FROM items
        WHERE jsonb_exists(tags,'ammo_capacity') OR jsonb_exists(tags,'arc_chain') OR jsonb_exists(tags,'ammo_load')`);

    const guns = rows.filter(r => r.tags?.ammo_capacity != null);
    const loads = rows.filter(r => r.tags?.ammo_load != null);
    // The item slim-down (2026-11) took out the only two guns; the checks below hold for whatever is authored.
    check('every ammunition weapon names its ammo type', guns.every(g => g.tags?.ammo_type), guns.filter(g => !g.tags?.ammo_type).map(g => g.id).join(', '));

    for (const g of guns) {
      const t = g.tags;
      check(`${g.id}: capacity is a positive number`, Number(t.ammo_capacity) > 0, t.ammo_capacity);
      // The live count is per-unit instance state, so two of them in one stack
      // would share a magazine and one would be silently refilled or emptied.
      check(`${g.id}: is unique, or two of them share a magazine`, t.unique === true, JSON.stringify(t.unique));
      // A weapon with no ammo_type can be fired dry and never refilled. That is a
      // legitimate choice for something disposable — but nothing authored today
      // means it, so an absent type is far likelier to be an omission.
      check(`${g.id}: declares what it eats`, typeof t.ammo_type === 'string' && t.ammo_type.length > 0, t.ammo_type);
      // …and something in the world must actually fit it, or the weapon is a
      // one-magazine weapon that reads like a reloadable one.
      check(`${g.id}: something in the world fits it`,
        loads.some(l => l.tags.ammo_load?.type === t.ammo_type),
        `${t.ammo_type} vs ${loads.map(l => l.tags.ammo_load?.type).join(',')}`);
    }

    for (const l of loads) {
      check(`${l.id}: load declares a type`, typeof l.tags.ammo_load?.type === 'string', JSON.stringify(l.tags.ammo_load));
      check(`${l.id}: load carries a positive number of units`, Number(l.tags.ammo_load?.units) > 0, JSON.stringify(l.tags.ammo_load));
    }

    for (const a of rows.filter(r => r.tags?.arc_chain != null)) {
      const arc = a.tags.arc_chain;
      check(`${a.id}: arc declares jumps`, Number(arc?.jumps) >= 1, JSON.stringify(arc));
      // Below 1 or the chain amplifies — every jump at least as hard as the last,
      // which is a room-clearing weapon rather than an arc. The engine clamps it
      // anyway; this catches the authoring mistake where it was clamped.
      check(`${a.id}: arc falls off rather than amplifying`, Number(arc?.falloff) > 0 && Number(arc?.falloff) < 1, JSON.stringify(arc));
      // An arc carrying status_chance would stun a whole room off one swing.
      check(`${a.id}: an arc weapon doesn't also apply statuses`, a.tags.status_chance == null, JSON.stringify(a.tags.status_chance));
    }
  }
}
