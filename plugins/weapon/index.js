/**
 * Weapon plugin — owns the player-initiated combat path (ADR-0001): target
 * resolution (`cmdAttack`), the player→enemy and player→NPC swing
 * (`resolveAttack` / `resolveAttackNpc`, including kill handling, corpse+loot
 * creation, and the enemy.killed / enemy.attacked emissions), and the
 * one-sided sleep-kill loop (`offlineSleepSwing`).
 *
 * The 1-second auto-attack tick stays raw in gameLoop.js (latency-critical);
 * it reaches these functions through registerPlayerCombat() — a plain function
 * reference injected at plugin load, never the Action dispatcher. Typed
 * `attack`/`kill`/`k` dispatch the ATTACK Action registered below.
 *
 * Combat *math* (playerAttackEnemy, pvpSwing, cooldowns, enemy AI) stays in
 * the engine — it's shared with the enemy-combat tick.
 */
import { randomUUID } from 'crypto';
import { wakeFromDream } from '../../server/engine/dreamscape.js';
import { query, logActivity } from '../../server/models/db.js';
import { getZoneEnemies, getZonePlayers, getZoneNpcs, getLivePlayer, getZone, createCorpse } from '../../server/engine/world.js';
import { setFlag } from '../../server/engine/flags.js';
import { playerAttackEnemy, playerAttackNpc, isOnCooldown, getCooldownRemaining, setCooldown, pvpSwingSleeping, registerPlayerCombat, killEnemyInstance, killNpcInstance, queuePowerAttack, powWindupMs, toughestAttacker, playerFleeRoll } from '../../server/engine/combat.js';
import { naturalWeaponStats } from '../../server/engine/mutations.js';
import { STANCES, getStance, setStance, isStance, swingInterval, armDodge, isDodging, stanceSummary, stanceTell, DODGE_WINDOW_MS } from '../../server/engine/stance.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { sendToPlayer, getBroadcast } from '../../server/engine/messaging.js';
import { allExits } from '../../server/engine/exits.js';
import { resolveForCommand, resolve as siftResolve, createSelectionState, formatSelectionPage } from '../../server/engine/sift.js';
import { findNpcTransformByName } from '../../server/engine/phantoms.js';
import { awardSkillUse } from '../../server/engine/skills.js';
import { getEquippedWeapon, resolveInventoryItem, patchInventoryCustomData } from '../../server/engine/inventory.js';
import { tagValue } from '../../server/engine/tags.js';
import { emit } from '../../server/engine/events.js';
import { registerAction, dispatchAction } from '../../server/engine/actions.js';
import { forceStand } from '../../server/engine/posture.js';
import { getZoneProtection } from '../../server/engine/protection.js';
import { escAttr } from '../../server/engine/text.js';

// The weapon_skill tag now carries the combat skill id directly. Guard against
// stale/garbage values (and the old blunt/bladed/energy strings on un-migrated
// weapons) by falling back to fists.
const COMBAT_WEAPON_SKILLS = new Set(['fists', 'blades', 'clubs', 'firearms', 'science']);
function weaponSkillId(wskill) {
	return COMBAT_WEAPON_SKILLS.has(wskill) ? wskill : 'fists';
}

// Turn a killed-result (from playerAttackEnemy, killEnemyInstance or an ALLY's
// npcAttackEnemy) into a lootable corpse: loot rides on the corpse (owner =
// corpseId) until looted, not dropped to the ground. Returns the clickable corpse
// link. Caller broadcasts.
//
// `where` is a player (the common case, corpse lands in their room) or a bare
// zone id string. The string form exists because an allied NPC can land the
// killing blow, and the body belongs where the KILL happened — which is the
// NPC's tile, not necessarily the player's. It reaches other plugins through
// registerPlayerCombat() rather than an import, so nothing imports weapon.
async function spawnEnemyCorpse(where, targetName, result) {
	const zoneId = typeof where === 'string' ? where : where?.current_zone;
	const corpseId = `corpse_${result.enemyId || randomUUID()}`;
	if (result.loot?.length) {
		// Every drop in one INSERT: a kill with five drops was five round trips.
		const params = [];
		const rows = result.loot.map((drop) => {
			const b = params.length;
			params.push(randomUUID(), corpseId, drop.item_id, drop.quantity, drop.custom_data ? JSON.stringify(drop.custom_data) : null);
			return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},0.8,$${b + 5})`;
		});
		await query(
			`INSERT INTO player_inventory (id,player_id,item_id,quantity,condition,custom_data) VALUES ${rows.join(",")}`,
			params,
		);
	}
	createCorpse({
		id: corpseId,
		name: `${targetName}'s corpse`,
		zoneId,
		expiresAt: Date.now() + 60 * 60 * 1000,
		butcher_table: result.butcher_table || [],
		butcher_difficulty: result.butcher_difficulty ?? 5,
	});
	return `<span class="action-link corpse-link" data-action="loot" data-target="${corpseId}" data-label="${escAttr(targetName)}'s corpse" title="Loot ${escAttr(targetName)}'s corpse">${targetName}'s corpse</span>`;
}

// ── Ammunition ───────────────────────────────────────────────────────────────
//
// The first consumable a weapon spends. Deliberately generic rather than owned
// by the one weapon that needed it: a magazine, a fuel tank and a battery pack
// are the same mechanism wearing three nouns, and the moment a second weapon
// wanted one, a bespoke implementation would have had to be written twice.
//
// Three rules.
//
// AN UNWRITTEN MAGAZINE IS A FULL ONE. `custom_data.ammo` is absent until the
// first shot, so a weapon that reaches a player by any route — bought, looted,
// granted — arrives loaded. The alternative is a weapon that appears broken.
//
// THE CHECK IS BEFORE THE SWING, THE SPEND IS AFTER IT LANDS OR MISSES. A dry
// weapon refuses without consuming the attack cooldown, so being empty costs you
// the shot rather than the shot and the next two seconds; a swing that HAPPENED
// costs a round whether or not it hit, because that is what a trigger pull is.
//
// ONLY `ammo_capacity` OPTS IN. Every weapon in the game predates this and none
// of them carries the tag, so all of them keep firing forever — the seam is
// provably a no-op against everything already authored.
const ammoOf = (row, cap) => {
	const raw = Number(row?.custom_data?.ammo);
	return Number.isFinite(raw) ? Math.max(0, Math.min(cap, raw)) : cap;
};
const ammoCapacity = (item) => {
	const cap = Number(tagValue(item, 'ammo_capacity'));
	return Number.isFinite(cap) && cap > 0 ? cap : 0;
};

// A ten-segment bar, because a bare number reads as inventory and a bar reads as
// a magazine. Same width whatever the capacity, so a 12-round revolver and a
// 40-unit tank are read the same way.
function ammoGauge(left, cap) {
	const filled = cap > 0 ? Math.round((left / cap) * 10) : 0;
	return `<span class="ammo-gauge">[${'█'.repeat(filled)}${'░'.repeat(10 - filled)}] ${left}/${cap}</span>`;
}

export async function resolveAttack(player, target, broadcast) {
	const equipped = await getEquippedWeapon(player);
	const dmg = equipped ? tagValue(equipped, "damage", {}) || {} : {};
	const wskill = equipped
		? tagValue(equipped, "weapon_skill") || "fists"
		: "fists";
	const weaponStats = equipped
		? {
				damage_min: dmg.min,
				damage_max: dmg.max,
				status_chance: tagValue(equipped, "status_chance"),
				weapon_skill: wskill,
				damage_type: tagValue(equipped, "damage_type") || "kinetic",
				// Buckshot: how many separate pellet groups the blast lands as.
				// Absent/1 = one impact, exactly as every weapon has always worked.
				spread: tagValue(equipped, "spread"),
				// Bulk decides how badly water fights your swing.
				weight: equipped.weight,
				min_skill: tagValue(equipped, "min_skill"),
				waterproof: tagValue(equipped, "waterproof"),
				water_shock: tagValue(equipped, "water_shock"),
				// A discharge weapon whose hit JUMPS to other things in the room.
				// Resolved inside the swing (see the ARC CHAIN note in combat.js) —
				// the same blow spreading, not a second attack.
				arc_chain: tagValue(equipped, "arc_chain"),
			}
		: // Bare hands, which for a mutated body are not necessarily bare. Returns
			// null for anyone who has grown nothing, so the literal below is what an
			// ordinary player still gets, unchanged.
			naturalWeaponStats(player) || {
				damage_min: 2,
				damage_max: 4,
				weapon_skill: "fists",
				damage_type: "kinetic",
			};
	// Dry weapons refuse here, BEFORE the swing — so being empty costs the shot,
	// not the shot and the cooldown behind it.
	const cap = equipped ? ammoCapacity(equipped) : 0;
	const rounds = cap ? ammoOf(equipped, cap) : 0;
	if (cap && rounds <= 0)
		return { type: "error", message: `The ${equipped.name} is empty. ${tagValue(equipped, 'dry_message') || 'It clicks, and nothing happens.'} ${ammoGauge(0, cap)}` };

	const result = await playerAttackEnemy(
		player,
		target.instanceId,
		weaponStats,
	);
	if (!result.success) return { type: "error", message: result.message };

	// The swing happened, so the round is gone — hit or miss. One write per shot
	// is a real cost on a path that already awaits two; it is affordable because
	// only ammo-bearing weapons reach it at all, and coalescing it into
	// flushDirtyResources is the obvious next move if that stops being true.
	if (cap) {
		const left = Math.max(0, rounds - 1);
		// ⚠ getEquippedWeapon CACHES this row on the player for a few seconds, so
		// the database write alone is not enough: the next swing inside the TTL
		// would re-read the old count and the magazine would never empty. `equipped`
		// IS the cached object, so writing through it keeps both in step.
		equipped.custom_data = { ...(equipped.custom_data || {}), ammo: left };
		await patchInventoryCustomData([[equipped.inv_id, { ammo: left }]]);
		result.message += ` ${ammoGauge(left, cap)}`;
	}

	// The weapon_skill tag is the skill id directly (fists/blades/clubs/firearms/
	// science). Train it on every swing — hit or miss — the closer the roll, the
	// better you learn (abs margin, see awardIp).
	await awardSkillUse(player.id, weaponSkillId(wskill), result.margin ?? 1);

	// Emit the player→enemy outcome here — the single chokepoint every player
	// swing passes through: manual `attack`/`kill` and the auto-attack loop in
	// gameLoop.js. Quest objective tracking hangs off enemy.killed/enemy.attacked,
	// and so does the combat audio layer, which is why it gets no third event of
	// its own — a parallel `combat.sfx` emit would be a second thing to forget on
	// a path this heavily reused. Every field below is additive; existing
	// subscribers keep destructuring exactly what they already took.
	const swing = {
		hit: result.hit !== false,
		damage: result.damage || 0,
		part: result.part,
		weapon: weaponSkillId(wskill),
	};
	if (result.killed) emit("enemy.killed", { actor: player, enemy: target, ...swing });
	else emit("enemy.attacked", { actor: player, enemy: target, critical: result.critical, ...swing });

	// An arc-chain weapon can kill things it was never aimed at. Those bodies are
	// made here, on the same path and by the same function as the primary's — the
	// engine returns loot and never a corpse, so anything it fells and this does
	// not bury would drop its loot into nowhere.
	for (const felled of result.arcKills || []) {
		const link = await spawnEnemyCorpse(player, felled.name, felled);
		broadcast(player.current_zone, {
			type: "zone_event",
			message: `${felled.name} goes down with the arc still on it. ${link}`,
			refresh: true,
		});
	}

	if (result.killed) {
		player.combatTargetId = null;
		const corpseLink = await spawnEnemyCorpse(player, target.name, result);
		broadcast(
			player.current_zone,
			{
				type: "zone_event",
				message: `${target.name} has fallen. ${corpseLink}`,
				refresh: true,
			},
			player.id,
		);
		result.corpseLink = corpseLink;
	} else {
		broadcast(
			player.current_zone,
			{
				type: "zone_event",
				message: `${player.handle} attacks ${target.name}.`,
				refresh: true,
			},
			player.id,
		);
	}
	return {
		type: "combat",
		message: result.message,
		killed: result.killed || false,
		crit: !!result.critical,   // a critical, for a 3D view's freeze frame (panels/street-comic.js)
		dmg: Number.isFinite(result.damage) ? result.damage : null,   // the fight HUD's damage number (foot-combat.js)
		corpseLink: result.corpseLink || null,
	};
}

function broadcastNpcSpeech(npc, speech, zoneId, broadcast) {
	if (!speech) return;
	const verb = speech.shout ? 'shouts' : 'says';
	broadcast(zoneId, { type: 'zone_event', message: `${npc.name} ${verb}, "${speech.line}"` });
}

export async function resolveAttackNpc(player, npc, broadcast) {
	const equipped = await getEquippedWeapon(player);
	const dmg = equipped ? tagValue(equipped, "damage", {}) || {} : {};
	const wskill = equipped ? tagValue(equipped, "weapon_skill") || "fists" : "fists";
	const weaponStats = equipped
		? { damage_min: dmg.min, damage_max: dmg.max, weapon_skill: wskill, damage_type: tagValue(equipped, "damage_type") || "kinetic" }
		: naturalWeaponStats(player) || { damage_min: 2, damage_max: 4, weapon_skill: "fists", damage_type: "kinetic" };

	const result = await playerAttackNpc(player, npc.id, weaponStats);
	if (!result.success) return { type: "error", message: result.message };

	// Assaulting an NPC is a crime (and killing a police NPC a graver one) — the
	// surveillance/wanted system charges it if witnessed. Emit the act, not the hit.
	emit("npc.attacked", { actor: player, npc });
	if (result.killed) emit("npc.killed", { actor: player, npc });

	if (result.hit) broadcastNpcSpeech(npc, result.npcSpeech, player.current_zone, broadcast);
	if (result.killed) {
		player.npcCombatTargetId = null;
		broadcast(player.current_zone, { type: "zone_event", message: `${npc.name} has been killed by ${player.handle}.`, refresh: true }, player.id);
	} else {
		broadcast(player.current_zone, { type: "zone_event", message: `${player.handle} attacks ${npc.name}.`, refresh: true }, player.id);
	}
	return { type: "combat", message: result.message, killed: result.killed || false };
}

export async function cmdAttack(targetStr, player, broadcast) {
	if (!targetStr) return { type: "error", message: "Attack what?" };
	// Initiating an attack interrupts any activity posture (sitting, butchering,
	// scavenging, …) — posture is the orchestrator; the activity plugins' ticks
	// see the posture change and discard their own state.
	forceStand(player, 'attacking');
	if (targetStr === 'door' || targetStr.startsWith('door ')) {
		const { cmdAttackDoor } = await import('../../server/engine/commands/doors.js');
		return cmdAttackDoor(targetStr.replace(/^door\s*/,'').trim(), player, broadcast);
	}
	const enemies = getZoneEnemies(player.current_zone);
	const result = enemies.length
		? resolveForCommand(targetStr, enemies, player, { verb: 'attack', combatScope: true })
		: { type: 'none' };

	if (result.type !== 'none') {
		const target = result.candidate;
		if (isOnCooldown(player.id, 'attack')) {
			player.combatTargetId = target.instanceId;
			player.npcCombatTargetId = null;
			return { type: "output", message: `Switching target to ${target.name}.` };
		}
		player.combatTargetId = target.instanceId;
		player.npcCombatTargetId = null;
		return resolveAttack(player, target, broadcast);
	}

	// No enemy matched — check for an NPC in the zone
	const zoneNpcs = getZoneNpcs(player.current_zone).filter(n => !n._dead);
	if (zoneNpcs.length) {
		const npcPool = zoneNpcs.map(n => ({ ...n, name: n.name }));
		let npcr = siftResolve(targetStr, npcPool);
		if (npcr.type === 'none') {
			// A hallucinating attacker is swinging at what they can SEE. If a
			// psychedelic has dressed this person up as something else, the name in
			// front of them is the transformed one — and swinging at it must land on
			// the real body, not miss on a technicality.
			const seen = findNpcTransformByName(player.id, targetStr);
			const real = seen && npcPool.find(n => n.id === seen.npcId);
			if (real) npcr = { type: 'match', candidate: real };
		}
		if (npcr.type === 'match') {
			const targetNpc = npcr.candidate;
			if (isOnCooldown(player.id, 'attack')) {
				player.npcCombatTargetId = targetNpc.id;
				player.combatTargetId = null;
				return { type: "output", message: `Switching target to ${targetNpc.name}.` };
			}
			player.npcCombatTargetId = targetNpc.id;
			player.combatTargetId = null;
			return resolveAttackNpc(player, targetNpc, broadcast);
		}
	}

	// No enemy or NPC matched — check for destructible infrastructure (generators,
	// junction boxes) before falling through to players.
	{
		const { cmdAttackDestructible } = await import('../../server/engine/commands/infrastructure.js');
		const infra = await cmdAttackDestructible(targetStr, player, broadcast);
		if (infra) return infra;
	}

	// No enemy or NPC matched — check for a player in the zone (live first, then offline)
	const liveOthers = getZonePlayers(player.current_zone).filter((p) => p.id !== player.id);
	const attackPool = liveOthers.map(p => ({ ...p, name: p.handle }));
	const atkr = siftResolve(targetStr, attackPool);
	if (atkr.type === 'ambiguous') {
		// SIFT's builtin replay path doesn't cover plugin verbs — replay the pick
		// through the ATTACK Action instead (dispatchParam feeds params.candidate).
		createSelectionState(player.id, atkr.candidates, { verb: 'attack', dispatchType: 'ATTACK', dispatchParam: 'candidate' });
		return { type: 'output', message: formatSelectionPage({ allCandidates: atkr.candidates, visibleIndex: 0, pageSize: 5 }) };
	}
	let targetPlayer = atkr.type === 'match' ? (getLivePlayer(atkr.candidate.id) || atkr.candidate) : null;
	let targetIsLive = !!targetPlayer;
	if (!targetPlayer) {
		const { rows } = await query(
			`SELECT * FROM players WHERE LOWER(handle) LIKE $1 AND current_zone=$2 AND id!=$3 LIMIT 1`,
			[`%${targetStr.toLowerCase()}%`, player.current_zone, player.id],
		);
		if (rows.length) {
			const live = getLivePlayer(rows[0].id);
			targetPlayer = live || rows[0];
			targetIsLive = !!live;
		}
	}
	if (!targetPlayer)
		return { type: "error", message: `Can't find "${targetStr}" here.` };

	// Live player: engage mutual auto-attack — pvpSwing handles all actual hits.
	if (targetIsLive) {
		if (player.pvpTargetId === targetPlayer.id)
			return { type: "output", message: `You're already fighting ${targetPlayer.handle}.` };
		if (isOnCooldown(player.id, 'attack'))
			return { type: "error", message: `You're still recovering. (${(getCooldownRemaining(player.id, 'attack') / 1000).toFixed(1)}s)` };
		player.pvpTargetId = targetPlayer.id;
		targetPlayer.pvpTargetId = player.id;
		if (targetPlayer.sleeping) {
			// Wake the sleeping player so they can fight back.
			wakeFromDream(targetPlayer);
			targetPlayer.sleeping = null;
			broadcast(null, { type: 'output', message: `${player.handle} attacks you, jolting you awake!` }, null, targetPlayer.id);
		} else {
			broadcast(null, { type: 'output', message: `${player.handle} is attacking you!` }, null, targetPlayer.id);
		}
		broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} engages ${targetPlayer.handle} in combat!` }, player.id, null, targetPlayer.id);
		emit('player.attacked', { attacker: player, target: targetPlayer });
		return { type: "combat", message: `You close in on ${targetPlayer.handle}. Combat begins.` };
	}

	// Offline sleeping player: start a one-sided auto-attack loop.
	if (getZoneProtection(targetPlayer.current_zone)) {
		return { type: "error", message: `A quantum forcefield crackles between you and ${targetPlayer.handle}. You can't reach them.` };
	}

	if (isOnCooldown(player.id, 'attack'))
		return { type: "error", message: `You're still recovering. (${(getCooldownRemaining(player.id, 'attack') / 1000).toFixed(1)}s)` };

	if (player.offlinePvpTargetId === targetPlayer.id)
		return { type: "output", message: `You're already attacking ${targetPlayer.handle}.` };

	player.offlinePvpTargetId = targetPlayer.id;
	broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} attacks ${targetPlayer.handle} in their sleep!` }, player.id);
	emit('player.attacked', { attacker: player, target: targetPlayer });
	return { type: "combat", message: `You begin attacking ${targetPlayer.handle} while they sleep.` };
}

export async function offlineSleepSwing(attacker, targetId, broadcast) {
	const { rows } = await query(`SELECT * FROM players WHERE id=$1`, [targetId]);
	if (!rows.length) { attacker.offlinePvpTargetId = null; return; }
	const target = rows[0];

	// Zone protection (forcefield): abort attack and notify attacker.
	if (getZoneProtection(target.current_zone)) {
		attacker.offlinePvpTargetId = null;
		broadcast(null, { type: 'output', message: `A quantum forcefield repels your attack. ${target.handle} is protected.` }, null, attacker.id);
		return;
	}

	// If target came online, switch to mutual PvP.
	const liveTarget = getLivePlayer(targetId);
	if (liveTarget) {
		attacker.offlinePvpTargetId = null;
		attacker.pvpTargetId = liveTarget.id;
		liveTarget.pvpTargetId = attacker.id;
		if (liveTarget.sleeping) wakeFromDream(liveTarget);
		liveTarget.sleeping = null;
		broadcast(null, { type: 'output', message: `${attacker.handle} attacks you, jolting you awake!` }, null, liveTarget.id);
		broadcast(attacker.current_zone, { type: 'zone_event', message: `${attacker.handle} engages ${liveTarget.handle} in combat!` }, attacker.id, null, liveTarget.id);
		broadcast(null, { type: 'combat', message: `${liveTarget.handle} woke up: combat begins!` }, null, attacker.id);
		return;
	}

	if (target.current_zone !== attacker.current_zone) {
		attacker.offlinePvpTargetId = null;
		broadcast(null, { type: 'output', message: `${target.handle} is no longer here. Combat ends.` }, null, attacker.id);
		return;
	}

	const result = await pvpSwingSleeping(attacker, target);
	if (!result) return;

	broadcast(null, { type: 'combat', message: result.attackerMsg, auto: true }, null, attacker.id);
	broadcast(attacker.current_zone, { type: 'zone_event', message: `${attacker.handle} attacks ${target.handle} in their sleep.` }, attacker.id);

	if (result.killed) {
		attacker.offlinePvpTargetId = null;
		// Reuse the canonical death mechanics so corpse capacity + starter outfit can't
		// drift from the live-death path. (Dynamic import avoids a load-time cycle with gameLoop.)
		const { spawnPlayerCorpse, equipStarterOutfit } = await import("../../server/engine/gameLoop.js");
		const { fireHook } = await import("../../server/engine/plugins.js");
		await query(`UPDATE players SET hp=0, offline_sleeping=FALSE, died_offline=TRUE WHERE id=$1`, [target.id]);
		const { corpseId, corpseName } = await spawnPlayerCorpse(target, attacker.current_zone);
		await query(`UPDATE players SET hp=$1, current_zone=anchor_zone, deaths=deaths+1 WHERE id=$2`, [target.hp_max ?? 100, target.id]);
		equipStarterOutfit(target.id, target.biological_sex || 'male');

		attacker.player_kills = (attacker.player_kills || 0) + 1;
		query('UPDATE players SET player_kills=player_kills+1 WHERE id=$1', [attacker.id]).catch(() => {});
		logActivity('pvp_kill', attacker.handle, null, target.handle);
		// Fire the same death signals the live path does, so murder news, death SFX, and
		// admin-protection retaliation apply to sleep-kills too (previously skipped).
		emit('player.death', { player: target, killer: attacker, cause: { type: 'pvp', label: `Killed by ${attacker.handle}` }, deathZone: attacker.current_zone });
		fireHook('player.death', target, attacker).catch(() => {});
		const corpseLink = `<span class="action-link corpse-link" data-action="loot" data-target="${corpseId}" data-label="${escAttr(corpseName)}" title="Loot ${escAttr(corpseName)}">${corpseName}</span>`;
		broadcast(attacker.current_zone, { type: "zone_event", message: `${target.handle} has died. ${corpseLink}`, refresh: true }, attacker.id);
		broadcast(null, { type: "combat", message: `You kill ${target.handle}.`, killed: true, corpseLink, auto: true }, null, attacker.id);
	}
}

// Admin toy: a screen-clearing energy beam that instantly kills through the real
// death paths — enemies (kill credit + loot + lootable corpse), NPCs (dead +
// 60s respawn), and players (the canonical handlePlayerDeath: corpse + respawn).
// `kamehameha <name>` targets one of any type (resolved enemy→NPC→player, exactly
// like `attack`); a bare `kamehameha` blasts every ENEMY in the room (it won't
// mass-wipe NPCs/players — name them to gib those). Emits the same kill events a
// real swing does, so quest tracking / audio / gossip / crime-witnessing fire.
// Admin-only.
const siftPick = (r) => r.type === 'match' ? r.candidate : r.type === 'ambiguous' ? r.candidates[0] : null;

export async function cmdKamehameha(targetStr, player, broadcast) {
	if (player.role !== 'admin') {
		return { type: 'error', message: `Unknown command: "kamehameha". Type HELP for commands.` };
	}
	const zoneId = player.current_zone;
	const enemies = getZoneEnemies(zoneId);

	let enemyTargets = [];
	let npcTarget = null;
	let playerTarget = null;

	if (targetStr) {
		// Same precedence as `attack`: enemy → NPC → live player in the room.
		const er = enemies.length ? resolveForCommand(targetStr, enemies, player, { verb: 'kamehameha', combatScope: true }) : { type: 'none' };
		if (er.type !== 'none') {
			enemyTargets = [er.candidate];
		} else {
			const npcs = getZoneNpcs(zoneId).filter(n => !n._dead);
			npcTarget = npcs.length ? siftPick(siftResolve(targetStr, npcs)) : null;
			if (!npcTarget) {
				const others = getZonePlayers(zoneId).filter(p => p.id !== player.id).map(p => ({ ...p, name: p.handle }));
				const cand = others.length ? siftPick(siftResolve(targetStr, others)) : null;
				if (cand) playerTarget = getLivePlayer(cand.id) || null;
			}
		}
		if (!enemyTargets.length && !npcTarget && !playerTarget) {
			return { type: 'error', message: `Nothing here matches "${targetStr}".` };
		}
	} else {
		if (!enemies.length) return { type: 'error', message: 'Nothing here to obliterate.' };
		enemyTargets = enemies;
	}

	// Charge-up, seen by the whole room (caller included).
	broadcast(zoneId, {
		type: 'zone_event',
		message: `<span class="battle-cry">${player.handle} draws both hands back: a sphere of blue-white light screams into being. KA…ME…HA…ME…</span>`,
	});

	const corpseLinks = [];
	for (const target of enemyTargets) {
		const kill = killEnemyInstance(player, target.instanceId);
		if (!kill) continue;
		emit('enemy.killed', { actor: player, enemy: target });
		corpseLinks.push(await spawnEnemyCorpse(player, target.name, kill));
	}
	if (npcTarget) {
		const npc = killNpcInstance(npcTarget.id);
		if (npc) emit('npc.killed', { actor: player, npc });
	}
	if (playerTarget) {
		// The canonical player-death path (corpse + respawn + death signals). killer
		// null + an admin cause, so it isn't logged as a PvP kill.
		const { handlePlayerDeath } = await import('../../server/engine/gameLoop.js');
		await handlePlayerDeath(playerTarget, null, { type: 'admin', label: 'Erased by a kamehameha' });
	}
	player.combatTargetId = null;

	const blast = `<span class="crit-tag">HAAAAAAA!</span> A pillar of light tears through the room.${corpseLinks.length ? ' ' + corpseLinks.join(' ') : ''}`;
	broadcast(zoneId, { type: 'zone_event', message: blast, refresh: true }, player.id);

	return { type: 'combat', message: blast, killed: true };
}

// Universal self-kill: run yourself through the canonical death path (corpse +
// clone-vat respawn + all death signals), killer null so it isn't a PvP kill.
// No item, target, or role required — an escape hatch for a player wedged in a
// broken state (e.g. a stuck flight session) as much as it is a quick way to
// test the respawn flow.
export async function cmdSeppuku(player, broadcast) {
	broadcast(player.current_zone, {
		type: 'zone_event',
		message: `<span class="crit-tag">${player.handle} kneels, draws a blade, and commits seppuku.</span>`,
		refresh: true,
	}, player.id);
	const { handlePlayerDeath } = await import('../../server/engine/gameLoop.js');
	await handlePlayerDeath(player, null, { type: 'suicide', label: 'Seppuku' });
	return { type: 'combat', message: '', killed: true };
}

// ── Stances ──────────────────────────────────────────────────────────────────
// `fight <stance>` is the risk/reward dial: hit, swing speed, and defense move
// together, and the 60s cooldown applies to EVERY change including back to
// normal — otherwise berserk has no downside, since you'd tap out of it the
// moment it started to hurt. The engine substrate (stance.js) owns the numbers
// and the writes; this owns the verb and the cooldown policy.
function stanceLine(player) {
	return `You settle into a <span class="stance-tag stance-${getStance(player)}">${getStance(player).toUpperCase()}</span> stance. <span class="stance-mods">${stanceSummary(player)}</span>`;
}

// Every stance line carries the stance on player_update so the HUD chip tracks
// it — the canonical vitals rule (docs/combat.md), not a bespoke message type.
function stanceReply(player, message) {
	return { type: 'combat', message, noRefresh: true, act: 'stance', player_update: { combat_stance: getStance(player) } };
}

export async function cmdFight(arg, player, broadcast) {
	const want = (arg || '').trim().toLowerCase();
	if (!want) return stanceReply(player, stanceLine(player));

	// Prefix match, so `fight cau` works. An exact id always wins over a prefix.
	const ids = Object.keys(STANCES);
	const id = isStance(want) ? want : ids.filter(s => s.startsWith(want))[0];
	if (!id) return { type: 'error', message: `No such stance. Pick one of: ${ids.join(', ')}.` };
	if (id === getStance(player)) return stanceReply(player, `You're already fighting ${id}. <span class="stance-mods">${stanceSummary(player)}</span>`);

	if (isOnCooldown(player.id, 'stance')) {
		return { type: 'error', message: `You're still locked into ${getStance(player).toUpperCase()}. (${(getCooldownRemaining(player.id, 'stance') / 1000).toFixed(1)}s)` };
	}

	setStance(player, id);
	setCooldown(player.id, 'stance');
	setFlag('player', 'combat_stance', id, player).catch(() => {});
	broadcast(player.current_zone, { type: 'zone_event', message: stanceTell(player, player.handle) }, player.id);
	return stanceReply(player, stanceLine(player));
}

// ── Power attack ─────────────────────────────────────────────────────────────
// `pow` is a WIND-UP, not a swing. It arms the one-shot power flag and **resets
// the swing timer** to 1.5x the stance interval — you throw away whatever
// progress your current swing had and commit to a longer one. The blow itself
// then lands through the ordinary auto-attack path, so target resolution,
// corpse/loot handling, and skill training are all the same code.
//
// It deliberately does NOT require being off the attack cooldown. In sustained
// combat that cooldown is almost always running (the gameLoop swings the instant
// it lifts), so gating on it made the move very nearly unreachable.
//
// Blocked in pacifist: you can still fight, you just can't commit to a haymaker.
export async function cmdPow(targetStr, player, broadcast) {
	if (getStance(player) === 'pacifist') {
		return { type: 'error', message: "Not from a pacifist stance: you're covering up, not committing." };
	}
	if (isOnCooldown(player.id, 'combat_move')) {
		return { type: 'error', message: `You're not set for it yet. (${(getCooldownRemaining(player.id, 'combat_move') / 1000).toFixed(1)}s)` };
	}

	// A named target routes through cmdAttack's SIFT resolution and engagement
	// rules rather than duplicating them; bare `pow` just re-aims whatever you're
	// already fighting.
	const target = (targetStr || '').trim();
	let engaged = null;
	if (target) {
		engaged = await cmdAttack(target, player, broadcast);
		if (engaged?.type === 'error') return engaged;   // bad target — nothing spent
		if (engaged?.killed) return engaged;             // it died on the way in; no wind-up to hold
	} else if (!player.combatTargetId && !player.npcCombatTargetId && !player.pvpTargetId && !player.offlinePvpTargetId) {
		return { type: 'error', message: 'Power attack what?' };
	}

	queuePowerAttack(player);
	setCooldown(player.id, 'combat_move');
	const windup = powWindupMs(player);
	setCooldown(player.id, 'attack', windup);

	// Winding up is visible — an opponent gets a beat to react to it.
	broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} winds up for a heavy blow.` }, player.id);

	// Engaging a new target produces its own line; send it first so the pane reads
	// in order, then hand back the wind-up as this command's reply.
	if (engaged) sendToPlayer(player.id, engaged);
	return {
		type: 'combat',
		noRefresh: true,
		progressMs: windup,
		act: 'pow',   // the fight HUD lights Power until the swing lands
		message: `You wind up for a <span class="pow-tag">POWER</span> swing.`,
	};
}

// ── Dodge ────────────────────────────────────────────────────────────────────
// +5 defense for 5s or until the next swing at you, whichever lands first. The
// "you cannot attack for the duration" half is enforced by setting the ATTACK
// cooldown to the same window — cmdAttack then refuses with its existing
// "still recovering" line and all four gameLoop auto-attack loops skip on their
// own, so this needs no new guard anywhere in the tick.
export async function cmdDodge(player, broadcast) {
	if (getStance(player) === 'berserk') {
		return { type: 'error', message: "You're too far gone to give ground." };
	}
	if (isDodging(player)) return { type: 'error', message: "You're already giving ground." };
	if (isOnCooldown(player.id, 'combat_move')) {
		return { type: 'error', message: `You're not set for it yet. (${(getCooldownRemaining(player.id, 'combat_move') / 1000).toFixed(1)}s)` };
	}

	armDodge(player);
	setCooldown(player.id, 'combat_move');
	setCooldown(player.id, 'attack', DODGE_WINDOW_MS);
	broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} gives ground, light on their feet.` }, player.id);
	return {
		type: 'combat',
		noRefresh: true,
		progressMs: DODGE_WINDOW_MS,
		act: 'dodge',
		message: 'You give ground, weight on the balls of your feet.',
	};
}

// ── Contested flee ───────────────────────────────────────────────────────────
// Walking out of a fight used to be free and instant. Now an attempt costs a
// full attack cycle and a contested roll — and because it burns the attack
// cooldown either way, it automatically "interrupts your attack": the auto-attack
// loops never get a spare cycle while you're trying to break away, so no guard is
// needed in the tick.
//
// A stale intent must not fire minutes later, after the fight it belonged to.
const FLEE_INTENT_TTL_MS = 15000;

const FLEE_FAIL_CLAUSES = [
	(n) => `${n} cuts you off.`,
	(n) => `${n} is right there, and there's no gap.`,
	(n) => `${n} shifts to block the way.`,
	(n) => `you can't get clear of ${n}.`,
];
function fleeFailClause(name) {
	return FLEE_FAIL_CLAUSES[Math.floor(Math.random() * FLEE_FAIL_CLAUSES.length)](name);
}

// One break-away attempt. Burns the attack cycle regardless of outcome — the
// attempt is what costs, not the success. Returns true if the move may proceed.
async function attemptFlee(player, direction, attacker) {
	const broadcast = getBroadcast();
	setCooldown(player.id, 'attack', swingInterval(player));

	if (await playerFleeRoll(player, attacker.hit)) {
		player._fleeIntent = null;
		sendToPlayer(player.id, { type: 'combat', noRefresh: true, message: `You break ${direction}!` });
		broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} breaks away to the ${direction}.` }, player.id);
		return true;
	}

	armFleeIntent(player, direction);
	sendToPlayer(player.id, {
		type: 'combat',
		noRefresh: true,
		progressMs: swingInterval(player),
		message: `You try to break ${direction}: <span class="flee-fail">${fleeFailClause(attacker.name)}</span>`,
	});
	broadcast(player.current_zone, { type: 'zone_event', message: `${player.handle} tries to break away: ${attacker.name} cuts them off.` }, player.id);
	return false;
}

function armFleeIntent(player, direction) {
	player._fleeIntent = { direction, at: player._fleeIntent?.at || Date.now() };
}

export function clearFleeIntent(player) {
	if (player) player._fleeIntent = null;
}

// The move gate. Registered with a stable owner string — tests/regress.js asserts
// on getRegisteredMoveGates().
export async function fleeGate({ player, direction, opts }) {
	if (opts?.bypassEncumbrance || opts?.fleeing) return;   // system moves, and our own retry
	const attacker = toughestAttacker(player);
	if (!attacker) { clearFleeIntent(player); return; }      // nobody on you — walking away is free

	// The attempt costs an attack cycle, so it has to wait for one. Remember
	// where you were headed and let the gameLoop retry when the cycle comes up.
	if (isOnCooldown(player.id, 'attack')) {
		if (!player._fleeIntent) {
			armFleeIntent(player, direction);
			sendToPlayer(player.id, {
				type: 'combat',
				noRefresh: true,
				progressMs: getCooldownRemaining(player.id, 'attack'),
				message: `You break off, looking for a gap to the ${direction}.`,
			});
		} else {
			armFleeIntent(player, direction);   // re-aim an existing attempt
		}
		return { block: true, silent: true };
	}

	return (await attemptFlee(player, direction, attacker)) ? undefined : { block: true, silent: true };
}
registerMoveGate(fleeGate, 'weapon:flee');

// Retried once per attack cycle from the gameLoop tick.
export async function tickFleeIntent(player) {
	const intent = player?._fleeIntent;
	if (!intent) return;
	if (Date.now() - intent.at > FLEE_INTENT_TTL_MS) { clearFleeIntent(player); return; }
	if (isOnCooldown(player.id, 'attack')) return;

	const attacker = toughestAttacker(player);
	// The fight ended while you were trying to leave — you asked to go, so go.
	if (!attacker) {
		clearFleeIntent(player);
		return completeFlee(player, intent.direction);
	}
	if (await attemptFlee(player, intent.direction, attacker)) {
		clearFleeIntent(player);
		return completeFlee(player, intent.direction);
	}
}

// `fleeing: true` exempts the move from our own gate, so a won contest can't
// re-enter it and roll again.
async function completeFlee(player, direction) {
	const { cmdMove } = await import('../../server/engine/commands/movement.js');
	const result = await cmdMove(direction, player, getBroadcast(), { fleeing: true }).catch(() => null);
	if (result) sendToPlayer(player.id, result);
}

// `flee [direction]` — the verb the client smartbar has advertised all along.
// It just routes into ordinary movement; the gate above is what makes it cost
// something. Bare `flee` picks a random exit.
export async function cmdFlee(arg, player, broadcast) {
	let direction = (arg || '').trim().toLowerCase();
	if (!direction) {
		const exits = allExits(getZone(player.current_zone));
		if (!exits.length) return { type: 'error', message: "There's nowhere to run." };
		direction = exits[Math.floor(Math.random() * exits.length)].dir;
	}
	const { cmdMove } = await import('../../server/engine/commands/movement.js');
	return cmdMove(direction, player, broadcast, {});
}

// The auto-attack tick in gameLoop.js sustains combat through these — raw
// function references, never the Action dispatcher (ADR-0001 hot path).
registerPlayerCombat({ resolveAttack, resolveAttackNpc, offlineSleepSwing, tickFleeIntent, spawnEnemyCorpse });

// Player-initiated combat is an Action. `params.candidate` carries a SIFT
// selection replay (a player pick from an ambiguous `attack <name>`).
registerAction({
	type: 'ATTACK',
	handler: async ({ actor, params, context }) => {
		const targetStr = params.targetStr ?? params.candidate?.name;
		return cmdAttack(targetStr, actor, context.broadcast);
	},
});

async function attack(args, raw, player, broadcast) {
	const targetStr = args.join(' ');
	return dispatchAction({ type: 'ATTACK', actor: player, params: { targetStr }, context: { broadcast } });
}

// RELOAD — shared with the flashlight's battery swap. `fireSpecializedAction`
// runs every handler for a verb and takes the first non-undefined answer, so this
// returns undefined whenever the equipped weapon takes no ammunition, and the
// torch keeps the verb. Neither plugin knows the other exists.
//
// A magazine goes in WHOLE: topping up a half-full one throws the difference
// away. That is the small piece of discipline that makes ammunition matter — you
// reload when you are nearly dry, not whenever you have a spare hand.
async function reloadWeapon(args, raw, player) {
	const equipped = await getEquippedWeapon(player);
	const cap = equipped ? ammoCapacity(equipped) : 0;
	if (!cap) return undefined;

	const type = tagValue(equipped, 'ammo_type');
	if (!type) return undefined;
	const have = ammoOf(equipped, cap);
	if (have >= cap) return { type: 'error', message: `The ${equipped.name} is already full. ${ammoGauge(cap, cap)}` };

	// Matched by TYPE, never by item id, so a second weapon can be authored
	// against the same ammunition without either one being edited.
	const mag = await resolveInventoryItem(player, { tag: 'ammo_load' });
	const pool = mag && tagValue(mag, 'ammo_load')?.type === type ? mag : null;
	if (!pool) return { type: 'error', message: `You have nothing that fits the ${equipped.name}.` };

	if (pool.quantity > 1) await query('UPDATE player_inventory SET quantity=quantity-1 WHERE id=$1', [pool.inv_id]);
	else await query('DELETE FROM player_inventory WHERE id=$1', [pool.inv_id]);

	const filled = Math.min(cap, have + (Number(tagValue(pool, 'ammo_load')?.units) || cap));
	equipped.custom_data = { ...(equipped.custom_data || {}), ammo: filled };
	await patchInventoryCustomData([[equipped.inv_id, { ammo: filled }]]);
	return {
		type: 'use',
		message: `${tagValue(equipped, 'reload_message') || `You reload the ${equipped.name}.`} ${ammoGauge(filled, cap)}`,
	};
}

export const specializedActions = [
	{ verb: 'attack', handler: attack },
	{ verb: 'kill',   handler: attack },
	{ verb: 'k',      handler: attack },
	{ verb: 'reload', requiredTag: 'ammo_capacity', handler: reloadWeapon },
];

export const commands = {
	kamehameha: (args, raw, player, broadcast) => cmdKamehameha(args.join(' '), player, broadcast),
	seppuku: (args, raw, player, broadcast) => cmdSeppuku(player, broadcast),
	fight: (args, raw, player, broadcast) => cmdFight(args.join(' '), player, broadcast),
	pow: (args, raw, player, broadcast) => cmdPow(args.join(' '), player, broadcast),
	power: (args, raw, player, broadcast) => cmdPow(args.join(' '), player, broadcast),
	dodge: (args, raw, player, broadcast) => cmdDodge(player, broadcast),
	flee: (args, raw, player, broadcast) => cmdFlee(args.join(' '), player, broadcast),
};

console.log('[weapon] Plugin loaded.');
