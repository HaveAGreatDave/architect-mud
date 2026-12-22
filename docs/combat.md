# Combat (As Built)

This documents the combat system **as it currently runs in the engine**, file by file, and it is
the source of truth for it.

*(This paragraph used to point at a `combat-and-stats-plan.md` holding the "agreed future scope".
No such file has ever existed in this repo — the July 2026 docs audit found it and recorded it as a
ghost link, and it survived the audit that found it. The scope it described — continuous skills,
IP-funded stats, per-part typed soak — has since shipped and is documented below, so there is
nothing left to link to. Design intent that hasn't shipped lives in
[design.md](design.md).)*

Primary files: [combat.js](../server/engine/combat.js) (combat math, cooldowns, enemy swings),
[stance.js](../server/engine/stance.js) (stance substrate: the modifier table, the dodge window, swing flavour),
[plugins/weapon/index.js](../plugins/weapon/index.js) (**player-initiated combat** — target resolution,
player swing, kill/corpse handling, sleep-kills), [commands/combat.js](../server/engine/commands/combat.js)
(loot; `steal` lives in [plugins/thievery](../plugins/thievery/index.js)), [gameLoop.js](../server/engine/gameLoop.js), [skills.js](../server/engine/skills.js),
[tunables.js](../server/engine/tunables.js). The gameLoop's 1s auto-attack tick reaches the plugin's
swing functions through `registerPlayerCombat` (engine combat.js) — raw function references injected at
plugin load, never the Action dispatcher (ADR-0001).

## To-hit

Both directions use the same shape (`combat.js`): a flat hit-vs-dodge comparison
plus a symmetric dice swing.

```
swing = 2d8 − 2d8 (range −14..+14; ~40% within ±2)
margin = (attackerHit − defenderDodge) + swing + darknessPenalty
hit = margin >= 0
```

- **Player → enemy:** `attackerHit = effectiveSkill(player, weaponSkill) + stanceHit`; `defenderDodge = enemy.dodge`.
- **Enemy → player:** `attackerHit = enemy.hit`; `defenderDodge = effectiveSkill(player, 'dodge') + stanceDefense`.

`stanceHit` / `stanceDefense` come from the player's combat stance (below). Stance defense is added to
the **defender's dodge term**, never to soak — so it also lowers the rate at which you get critted,
since crit is `margin >= crit_threshold`.

### Darkness penalty

`darknessHitPenalty` (`combat.js`) subtracts **1 to-hit per light-ladder step dimmer than `clear`**,
bottoming out at −5 in pitch dark; `clear`/`bright`/`blazing` give no penalty (and no bonus — darkness
only ever hurts). The step comes from `getZoneVisibility(zone).category` on the 8-step ladder
(`pitch_dark→murk→dark→gloomy→dim→clear→bright→blazing`) via `lightHitPenalty` (`environment.js`). It is
applied **from the attacker's own perceived light**: player-initiated swings (`playerAttackEnemy`,
`playerAttackNpc`, `pvpSwing`) run the `visibility.perceive` hook first, so a lit flashlight cancels the
penalty for that attacker; monster/NPC swings (`enemyAttackPlayer`, `npcAttackPlayer`) eat the raw zone
darkness. Mob-vs-mob paths (`enemyAttackNpc`/`enemyAttackEnemy`/`npcAttackEnemy`) apply the raw zone darkness
too, so every combat direction respects the light level.

**The attack matrix is now complete.** Every attacker/defender pairing has a function in
`combat.js`: `playerAttackEnemy` · `playerAttackNpc` · `pvpSwing` · `enemyAttackPlayer` ·
`enemyAttackNpc` · `enemyAttackEnemy` · `npcAttackPlayer` · `npcAttackNpc` · **`npcAttackEnemy`**.
The last of those is what makes an allied NPC possible at all, and it is the only one built from
*two* halves rather than one: the attacker side is `npcAttackNpc`'s (`flags.hit`, `flags.weapon`, the
shared `_lastAttack` cooldown), the defender side is `applyStrikeToEnemy`'s (authored body-part
weights, **typed soak**, the enemy damage observers). Skipping the second half is the bug where an
ally's blow cuts through carapace armour the player's identical blow cannot. **Kill credit is the
CALLER's** — pass `{ credit: player }` — so `combat.js` never learns what an ally is; the policy half
lives in [plugins/ally](../plugins/ally/README.md).

### Type effectiveness — what the target IS, not what it is wearing

`typeEffectiveness(target, damageType)` (`combat.js`) is a multiplier on the damage **roll**, applied
in every path that rolls damage: `playerAttackEnemy`, `enemyAttackPlayer`, `npcAttackPlayer`,
`npcAttackEnemy`, `pvpSwing`, `applyStrikeToPlayer`, `applyStrikeToEnemy`.

Today it answers for exactly one type. **`chemical` is a specialist**: full damage against a target
whose content says `flags.vermin`, and `chemical_nonvermin_scale` (default **0.3**) against anything
else — including every player, who have no `flags` at all. Currently flagged vermin: sewer roach,
printer roach, choke swarm, sewer rat, sewer bat.

Three decisions in that, worth reading before you extend it:

- **It is a multiplier, not soak.** Soak is subtractive and floored at 1, so a flat resistance number
  that reads as meaningful on a rat is a rounding error on a 95-HP boss.
- **Resistance is the DEFAULT and vulnerability is opted into.** Authoring `armor_soak: {chemical: n}`
  onto every enemy instead is 60-odd files today and a silent hole in every enemy added tomorrow.
- **It scales the value the injury seam scores, not just the HP loss** (`raw`/`gBase`/`pvpBase`, not
  `amt`), or a resisted blow would wound as hard as an effective one.

The point of the gate is headroom: with chemical meaning *specialist*, a later broad-spectrum agent
that ignores it is a genuine escalation rather than a bigger number.

⚠ An enemy keeps `dodge` as a top-level column; an NPC keeps it in `flags.dodge`. `enemyAttackEnemy`
reads `defender.flags?.dodge` against an enemy, which is why enemy-vs-enemy almost never misses. That
is a known bug, not a pattern to copy.

`effectiveSkill = skill level (floor(player_skills.ip/100), 0–10) + average of the skill's governing stats` (`skills.js`). It can exceed 10.
There is no `dodge_base` term any more — `dodge`/`effectiveSkill('dodge')` is the whole defense value.
Monsters use a simplified pair of integer ratings, `hit` and `dodge` (both default 1); their old
`stat_str/stat_agi/stat_end` columns are no longer read.

## Damage

Player weapons are still a single typed roll. **Monster** attacks are a list of typed
components (e.g. `1–2 kinetic` + `2–3 energy`), each rolled, boosted, and soaked on its own,
then summed:

```
// player → enemy (single component)
damage = random int in [damage_min, damage_max]
if critical: damage = floor(damage × crit_multiplier)   // crit when margin >= crit_threshold
if struck part == head: damage = floor(damage × head_damage_multiplier)
damage = max(1, damage − enemyPartSoak(struck part, damage_type))

// enemy → player (multi-component)
for each component {min,max,type}:
  amt = random int in [min,max]
  if critical: amt = floor(amt × crit_multiplier)
  if struck part == head: amt = floor(amt × head_damage_multiplier)
  total += max(0, amt − playerPartSoak(struck part, component.type))
damage = max(1, total)
```

Tunable defaults (`tunables.js` / `combat.js`): `crit_threshold = 8`, `crit_multiplier = 1.5`,
`head_damage_multiplier = 1.5`, `soak_mismatch_factor = 0.25`.

### Body parts

`rollBodyPart(weights?)` does a weighted pick. The player (the defender when a monster swings)
uses the global `body_part_weights` tunable
(default `head:10, torso:40, left_arm:12, right_arm:12, left_leg:11, right_leg:11, feet:4`). A **monster**
(the defender when a player swings) uses its own `body_parts`: a list of `{part, weight, soak}`
entries editable per-monster in the dev panel, defaulting to that same standard spread. Each entry
carries its own typed `soak` map, so a monster soaks the player's hit against the struck part's
armour — replacing the old single monster-wide `soak`/`armor`. A monster with no `body_parts`
soaks **nothing** (`enemyPartSoak` returns 0 — there is no flat-armor fallback).

arms→hands, legs→legs, feet→feet. The low-weight `feet` part (weight 4) lets the `feet` armour
slot's typed soak actually reduce damage when the feet are struck — surfaced per-region in the
`gear` screen.

> **`feet` must stay in the authored `body_part_weights` tunable.** The DB value
> OVERRIDES the engine default rather than merging with it, and it shipped
> without a `feet` key — so feet were struck 0% of the time, the entire `feet`
> armour slot was decorative across six footwear items, and `aim feet` was a pure
> −7 penalty you could never collect on (`aimedWeights` returns the map unchanged
> when the part is absent). Restored to 4. Anything editing that tunable in the
> dev panel must keep every part it means to be reachable.

### Aiming (`aim`)

**Opt-in, and free to ignore.** The weighted roll above is the default and always sufficient. A
player may call their shot with `aim head` / `aim left leg` / `aim auto` (the verb lives in
[plugins/injury](../plugins/injury/index.js)); it persists until changed and **resets to auto on
login**, deliberately — it is in-memory only, with no flag write and no hydration path to go stale.

Aim **biases** `rollBodyPart`'s existing weights rather than adding a second targeting path
(`aimedWeights`): the aimed part takes ~70% of the pool and everything else keeps a quarter of its
weight, so a missed aim still lands somewhere and a creature lacking that part falls through to its
ordinary spread. The engine reads `player._aimPart` — a plain field armed by the plugin, the same
one-way shape `_powQueued` uses — so with the plugin absent, combat is byte-identical.

Cost is a to-hit penalty in margin units (`AIM_PENALTY`): head −8, feet −7, arms/legs −6, torso 0.
Weapon skill buys back `floor(skill/2)` down to a shared floor of **−2** — one legible rule: *a novice
pays the full anatomy cost, a master pays 2 for any shot they call.* Aiming is never free, or leaving
it switched on permanently would be strictly correct. Applied in **both** `playerAttackEnemy` and
`pvpSwing`.

Hit chance in an even matchup (unaimed baseline is **54%**):

| aim at | skill 1 | skill 3 | skill 6 | skill 12+ |
|---|---:|---:|---:|---:|
| centre mass | 54% | 54% | 54% | 54% |
| arm / leg | 12% | 23% | 30% | 38% |
| feet | 8% | 17% | 30% | 38% |
| head | 5% | 12% | 17% | 38% |

On foot in a street fight the same verb is on a picker (`T` on the lock), which shows each part's odds from
`aimOdds`, the swing's own sums; see [proposals/fight-feel.md](proposals/fight-feel.md#called-shots-phase-2). A wounded
enemy leg slows its swing and chase and a maimed one puts it down; a head wound dazes it out of a turn.

#### How a player finds out, and why it's a person who tells them

That table is the whole reason the discovery path is what it is. At skill 1 a called head shot lands
**5%** of the time, so "you can aim" is not a tip — handed over unqualified it is a way to make a new
player worse at the game with no way to see why.

So two things carry the caveat:

- **`aim` quotes YOUR cost, not the constant.** `aimReadiness()` in the plugin reads the equipped
  weapon's `weapon_skill`, the player's effective skill, and then calls **`aimHitPenalty` itself** —
  the same function the swing uses — so the number on screen is the number in the maths, and the
  trainer and the tool cannot drift. It reports one of three bands: *a gamble, not a tactic* /
  *already bought back N* / *as cheap as it ever gets*.
- **Rusty teaches the verb** (`TEACH_AIM`, a dialogue action returning a `dialogue_line`, which is
  the seam that lets an NPC's spoken line carry a live `teachVerb` shimmer).

It used to be an ambient one-shot on your first durable wound, keyed on `player_flags.taught_aim`.
That fired at precisely the moment your skill was lowest — the verb was a trap exactly when the game
introduced it — and the "you're ready for this" wording was unreachable for anyone but a high-stat
build, since first-wound and first-training are the same moment for everyone else. A lesson whose
answer is *not yet* needs someone who is still standing there when the answer becomes *now*. Both the
hint and its flag are gone.

### The execution shot

A called head shot can kill outright. Three conditions, all chosen or earned:

1. the attacker **deliberately** aimed at the head (`_aimPart === 'head'`),
2. the blow actually landed on the head, and
3. it was a **critical**.

**There is no hidden roll** — the rarity is emergent. Aiming high costs −8 to hit, so a novice's
margin cannot arithmetically reach the +8 crit threshold: it is *0%* until you train, not merely
unlikely. Per swing:

| weapon skill | vs weak mob | vs tough | vs elite / PvP |
|---:|---:|---:|---:|
| 1–3 | **0.0%** | 0.0% | 0.0% |
| 6 | 3.9% | 0.3% | 0.0% |
| 12 | 47.2% | 22.6% | 3.9% |
| 18 | 71.8% | 58.3% | 28.5% |

**The weapon decides lethal vs non-lethal.** With `clubs` or `fists` a successful called head shot
knocks the target out instead of killing them. It's the stealth system's rule reused as is: a blade
to the skull is a killing, never an attempt to knock someone out. So the two routes to
unconsciousness agree and no new verb is needed. You chose the outcome when you picked up a bat instead of a knife. See
[systems-stealth.md](systems-stealth.md#the-rule-that-shapes-everything) for why this does not
contradict "combat is to the death".

Two guards (`executionShot`):

- **The damage floor** — the blow must be ≥25% of the target's `hp_max` *after soak*. A 600 HP boss
  would need 150 damage in one strike, so it can never be cheesed. This is what stops "one hit"
  meaning "one hit on anything".
- **Falling short still ruins the skull.** A called crit under the floor forces a **Maimed** head via
  `forceSeverity` on the damage payload — combat's decision, not a second roll. So the shot is worth
  attempting against big targets even though it can't kill them.

Head armour is the counterplay: enough soak pushes the attacker under the floor, which finally gives
the `head` slot a job. **Symmetric in PvP** — a helmet is the only thing between you and a skilled
sniper.

**Enemies never set `_aimPart`, so a mob cannot execute a player** — `enemyAttackPlayer` consults
none of the aim machinery. This is always something a player chose to do, never something that
happens to them, the same principle the stealth system uses for knockouts.

That is **reserved rather than permanent**: truly elite enemies will aim once such enemies exist
(decided 2026-07-30), because the "no mob can one-shot you" guarantee is safe to spend on a named,
telegraphed opponent and reckless to spend on a street thug. See
[injury-system.md §15](proposals/injury-system.md) for the four-step wiring — in particular that the
enemy must pay `aimHitPenalty` too, or the rarity curve that makes this fair disappears.

### Buckshot (`spread`)

A weapon tagged `spread: N` (2–4) lands as N **separate impacts** instead of one. Each rolls its own
body part, is soaked **separately** against the armour covering that part, and fires its own damage
event; the whole lot is summed for HP. `splitSpread` distributes the remainder, so nothing is lost.
Absent or `1` is the single-impact path every weapon has always used.

This exists because one big roll saturated the injury curve. The breacher shotgun (18–34 against a
40 HP body) cleared the Maimed bar on ~71% of hits **unarmoured and 40% through heavy armour** —
armour had a flat line where every other weapon had a curve. Splitting the same damage three ways:

| soak | any injury | maimed | avg damage |
|---:|---|---|---|
| 0 | 100% → 31% | **71.3% → 2.7%** | 28.6 → **28.6** |
| 6 | 100% → 5% | 40.3% → 0.0% | 22.6 → 10.6 |

Lethality is untouched unarmoured; the guaranteed maim is gone; and per-group soak means **armour is
far better against shot than against a slug**, which is both realistic and the point. Currently on
`item_breacher_shotgun` (3) and `item_riot_shotgun` (2).

**Both directions are wired.** Enemies carry a component list rather than item tags, so their
authoring surface is **`enemies.flags.spread`** instead of a weapon tag — same helper, same mechanic,
different place to write it down. (Enemy flags have no section in
[flags-keys.md](flags-keys.md) as a class, so this one is documented here.) On the enemy side each
component is rolled **once** and its damage split across the groups, never re-rolled per group —
otherwise a spread weapon would quietly deal more total damage than the same weapon firing a slug.
No enemy authors it yet; tag a shotgun-carrying mob to switch it on.

### Fighting in water

`waterCombatPenalty(zone, weaponStats, skill)`. Water state is read straight off the zone —
terrain `water`, `flags.water`, `flags.underwater`, the same test the swimming plugin uses — so
the engine needs no plugin import and this holds on every attack path including the auto-attack
tick.

- **A firearm does not fire.** Wet powder, and no amount of skill fixes it.
- **Melee is dismal, and *how* dismal depends on the weapon's BULK as much as your skill.** A
  knife is a thrust, which water barely argues with; a big sword is a swing, which is the exact
  motion water refuses to allow. `weight` (grams) is the proxy, so this needs no new authoring:
  ≤1000 g unaffected, ≥4000 g hopeless.

| weapon | unskilled damage in water |
|---|---:|
| knife (700 g) | ~97% |
| shortsword (2400 g) | ~64% |
| chainblade (4400 g) | ~15% |

Two independent outs — **be good, or carry something small** (`relief = max(mastery, 1 − bulk)`).
A novice with a knife fights nearly normally; a master with a chainblade manages; a novice with a
chainblade is worse off than unarmed. Mastery scales between skill 8 and 18, and a master is never
*better* in water than out.

- **`waterproof`** exempts anything actually built for it — the Tidewell speargun.
- **`water_shock`** (the Halcyon ComplyMate taser) works perfectly, which is the problem: the water
  is the circuit, so it earths through every enemy and every player in the zone at 60% — including
  the person holding it. Capped so it is humiliating, never lethal. Resolved as part of the same
  blow, not a second attack: no extra cooldown, no second to-hit roll.

### Fighting something in the air — `flags.flies`

The mirror image of the water rule, and it uses the same `weight` proxy with the
opposite sign. **Water punishes the long weapon** (a swing is the motion water
refuses to let you make); **air punishes the short one** (you simply cannot
reach). No new authoring — `flightCombatPenalty(enemy, weaponStats, skill)`
returns a `hitMod` between 0 and −7:

| | novice (4) | trained (12) | grounded |
|---|---|---|---|
| bare fists | 23% (−7) | 92% (−5) | 77% |
| scrap shiv (300 g) | 30% (−6) | 92% (−5) | 77% |
| Orme Trueline shortsword (2200 g) | 54% (−3) | 97% (−3) | 77% |
| sledgehammer (8000 g) / any firearm | 77% | 100% | 77% |

Two independent outs, exactly as in water: **be good, or carry something that
gets there.** Firearms and thrown weapons are exempt outright — shooting it down
is the intended answer.

**A stunned flier is a GROUNDED flier** and the penalty lifts entirely. That is
the loop this exists to create: you can't reach it, so you drop it (a taser's
`status_chance`, an unaimed head crit), then you get to use the weapon you
actually brought. This is why the function takes the live enemy *instance*, not
the template — and it's what gives the taser a job no gun does. The hit line
reads `GROUNDED` instead of `STUNNED` when the target flies.

A melee miss against a flier says **why** ("It is above you. You need reach, or
something that shoots."), or a run of misses reads as bad luck rather than the
wrong tool.

> There is deliberately **no `reaches_flight` weapon tag.** Weight alone decides,
> because a tag no item carries is exactly how `flies` sat unread for months in
> the first place. Add the override when a weapon exists whose reach its weight
> misrepresents — a long light spear — and not before.

### Stun and radiation on the hit path

Two small readers, both for data that already existed:

- **A head crit STUNS** — but only an **unaimed** one. A called head shot already
  pays out as an execution or a knockout, so stacking a stun on top would be two
  rewards for one event. Aiming buys the bigger outcome; not aiming still makes a
  lucky head crit worth something. Deliberately **not** applied on the
  enemy→player path: a mob taking your turn away is the same agency theft the
  knockout rules refuse, and the old `TODO(phase5)` there is now answered with a
  no.
- **`flags.radiates` + `flags.radiation_damage`** on an enemy dose the player when
  it lands a blow (Rad Mutant +5, a Redline horror +8). Authored long before
  anything read them; `player.radiation` and the `irradiated` effect already
  existed, so this is a reader, not a system.

### What a part GIVES — `body_parts[].grants`

A body part can carry a `grants` block. While it is intact the creature has that
capability; **Maim it and the capability is gone**. This is what turns anatomy
from a damage-location table into a set of things worth aiming at for a reason
other than "more damage".

| key | effect when the part is destroyed |
|---|---|
| `component: <n>` | that index of the creature's `weapon` array **stops firing** — the arc goes out, the bite stops |
| `dodge: <n>` | it loses that much evasion (floored at 0 — a wrecked thing is easy to hit, never impossible to miss) |
| `capability: "<name>"` | the named capability is lost; read with `enemyHasCapability(enemy, name)` |

**A shared component behaves like a pair.** Two parts granting `component: 0`
keep it alive until *both* are destroyed, which is how a creature with two
tendrils should work without a special case.

**A creature always keeps at least one attack.** If every component is silenced,
the last one survives — something that cannot strike is a corpse that has not
been told, and it would stand there being hit forever.

Authored today: the **Heavy Enforcer's** energy arc dies with its torso emitter,
the **gill mutant's** edged bite dies with its head, the **tar-pit horror's**
tendrils share one attack and both carry `grab`, and the **harbour lurker's**
fins are worth 2 dodge each — take both and dodge 4 becomes dodge 0.

Deliberately **not** in the block: `soak`. Parts already carry their own typed
soak, and a second creature-wide plating number in the same place would be two
knobs that look like one.

Nothing consumes `capability` yet, by design — the seam exists so a behaviour can
gate on `grab` without this layer learning about that behaviour.

### `status_chance` — the tag that finally does something

Weapons authored `status_chance` (e.g. `{ "stunned": 0.3 }`) for a long time with
exactly one reader — `plugins/weapon/index.js` copied it into `weaponStats` and
**`combat.js` never looked at it**, so the ComplyMate taser's 30% stun had never
once fired. `rollWeaponStatus()` is that missing reader, rolled on every landed
hit in `playerAttackEnemy` and `pvpSwing`.

**`stunned`** did not exist either. Rather than invent a turn-skip mechanic (the
thing `combat.js` has a standing TODO about), it reuses what `dodge` did before the
order of blows: **lock the attack cooldown**. `cmdAttack` then refuses with its existing
"still recovering" line and all four auto-attack loops skip on their own — no new
guard anywhere in the tick. Two shapes, because readiness lives in two places:

| target | how it is stunned | how it is enforced |
|---|---|---|
| player | `applyStun` → cooldown + the `stunned` status | every attack path already checks the cooldown |
| enemy | `_stunnedUntil` on the instance | `enemyAttackPlayer` returns null, beside the `isOut` guard |

**NPCs are deliberately not covered** — they have no status list and no equivalent
readiness field, so a stun would be silent. `applyStun` returns `false` rather
than pretending, and that is asserted.

Non-`stunned` effects only land on something with a status list, so a mob cannot
be set on fire by this path. Food uses the same tag through a different door — see
[systems-survival.md](systems-survival.md#hunger--thirst).

### Weapons above your grade (`min_skill`)

`min_skill` (e.g. `{ "blades": 6 }`) is **two different gates, deliberately split**:

- **Buying is a hard refusal.** A vendor will not sell you a weapon you visibly cannot handle
  (`vendor.js`, at the purchase point) — you can never buy your way past the ladder.
- **Using one is a soft penalty.** `underskilledPenalty()` costs you `-1` to-hit per level short
  and up to 75% of your damage (floored at 25%). **Never an equip block.**

That split is the point: "you may not hold this" is a rule, whereas "you are visibly terrible with
this" is a story, and it leaves the looted-a-great-sword-too-early moment intact instead of
deleting it.

### Injuries, and the `baseDamage` contract

Where a hit lands now outlives the fight — see [systems/injury](proposals/injury-system.md). Two
things combat owes that system:

- `fireDamageToPlayer` / `fireDamageToEnemy` ([damage-events.js](../server/engine/damage-events.js))
  fire at every damage site. Observers are **notified, not consulted** — nothing they return is read
  and they cannot change the damage.
- Each payload carries **`baseDamage`** alongside `damage`: the same roll, soaked, but *without* the
  crit and head multipliers. The injury system scores the base, because crit and head already lower
  its threshold and were otherwise counted twice. **`damage` is unchanged** — this affects how often
  a blow wounds, never how hard it hits. (`pow` is deliberately included in `baseDamage`: a called
  haymaker at a knee should break it.)

Enemies are wounded too, in memory on the instance. Combat reads two plain fields the plugin
maintains: `enemy._injuryHitMod` (wounded arms degrade its swing, in `enemyAttackPlayer`) and
`enemy._injuryFleeMod` (wounded legs cost it the `mobFleeRoll` contest). Both absent = unchanged.

### Soak (armour)

Players carry a per-slot soak structure on `player.soak`, built by `recomputeArmor()`
([inventory.js](../server/engine/commands/inventory.js)):

```
player.soak[slot] = { soak: { kinetic: N, energy: N, ... } }
```

Soak comes only from the `armor_soak` tag on equipped pieces; the old flat `armor` int is gone.
`resolveSoak(soakMap, damageType)`: if the map has the incoming damage type, use it in full;
otherwise reduce by `max(other values) × soak_mismatch_factor` (0.25). Enemies use their own typed
`soak` map (from `body_parts`), or take full damage if they have none.

`recomputeArmor()` runs at login and again on every equip, unequip, and bulk-drop
([inventory.js](../server/engine/commands/inventory.js)), so armour changes take combat effect
immediately.

## One swing, more than one thing

Three tags make a single blow land on more than one target, and all three are
resolved **inside** `playerAttackEnemy` rather than in a plugin. That is the same
decision each time: they are the same blow spreading, not a second attack — no
extra cooldown, no second to-hit roll, and no ordering problem with the kill (a
plugin reacting to `enemy.attacked` would resolve after the primary's corpse had
already been made, which is visibly wrong when the spread is what ended the fight).

| tag | shape | what it does |
| --- | --- | --- |
| `spread` | number | buckshot: the blast lands as N separate impacts on the SAME target, each rolling its own body part and soaked separately |
| `water_shock` | flag | fired in water, the charge earths through everyone present including you |
| `arc_chain` | `{jumps, falloff}` | the hit JUMPS to other hostiles in the room, carrying `falloff` of the previous link each time |

**`arc_chain`** ([combat.js](../server/engine/combat.js), the ARC CHAIN block).
Each jump goes through `applyStrikeToEnemy`, so every link rolls its own body
part and is soaked by whatever armour covers it — an arc into a plated thing
fizzles exactly as any energy hit on it would. Note that `water_shock` above it
writes `other.hp` by hand and therefore leaves anything it kills sitting in the
room at zero HP; **do not copy that** — it is the bug `applyStrikeToEnemy` exists
to prevent. Arc kills come back as `result.arcKills` and are buried by the weapon
plugin, because the engine returns loot and never a body.

Two limits are deliberate. It reaches **enemies only** — jumping to a person is
an assault nobody aimed, and charging that honestly means the surveillance system,
not this function. And it does **not** carry `status_chance`: a chain weapon that
stunned everything it touched would be a crowd-control button wearing a weapon's
clothes. `jumps` is clamped to 6 and `falloff` below 1, so an authored typo can
neither arc forever nor amplify.

First weapon: the Kolvig ARC-7 discharge lance (`item_arc_lance`), 2 jumps at
0.55 — and `water_shock` as well, because an arc weapon fired while standing in
water, earthing through the idiot holding it, is the joke writing itself.

## Ammunition

Owned by the weapon plugin, not the engine — see
[plugins.md](plugins.md). Three rules: an **unwritten magazine is a full one**
(so a weapon that arrives by any route is loaded); the **check is before the
swing and the spend is after it**, so being dry costs the shot rather than the
shot and the cooldown, while a swing that happened costs a round whether or not
it hit; and only `ammo_capacity` opts in, so every weapon authored before the tag
existed still fires forever. `ammo_type` ↔ `ammo_load.type` is matched by **type,
never item id**, so two weapons can share ammunition with neither one edited.

## Weapons

`resolveAttack()` ([plugins/weapon/index.js](../plugins/weapon/index.js)) reads the one equipped
item tagged `weapon` and pulls `damage` (`{min,max}`), `weapon_skill`, `damage_type`, `status_chance`
from its tags. Unarmed default: 2–4 kinetic, `fists`. `status_chance` **is** applied on every landed
hit — see [§`status_chance`](#status_chance--the-tag-that-finally-does-something) above. (This
paragraph claimed it was "read but never used" until 2026-08-15; it had been live for some time, and
the correction is here rather than a deletion because two audits believed the stale sentence.)
Monsters carry
their own `weapon` instead: a JSONB list of `{type, min, max}` damage components edited in the
dev panel; if empty, the fallback is a fixed `1–3` strike typed by `flags.damage_type` (default
`kinetic`) — the legacy `damage_min/damage_max` columns are not read.

## Range: reach, bands and bodies

Every weapon has a reach in metres (`client/shared/weapon-reach.js` `reachOf`): its own `reach_m` if it states one, otherwise by skill (bare hands 1.8, blades 2.0, clubs 2.6, firearms and thrown 30). A swing past it finds air.

- **On foot in GLASS** the distance is the real one between you and the enemy (streetfoes `swingCheck`), so a knife has you step in where a bat doesn't. An enemy is a body: the view stops you walking through it (`freelook-view.js` `footBodies`).
- **In text** the distance is a band (plugins/ring): `close` 1.5 m, `reach` 3, `short` 8, `far` 20. Every pair starts close, which is how every fight played before. `retreat` backs you a band away from everything on you, `advance` steps you a band in at your target, and `range` says where they stand. A step takes 0.8 s to finish and the next can't start for 3 s. An enemy past its own reach (3.2 m, or `flags.reach_m`) swings at air and comes after you a band a step on the 1 s tick.

Footing, flanking and the cost of moving in 3D are the next phases, not built.

## Stances

`fight <stance>` (weapon plugin) is the risk/reward dial. Five stances, prefix-matched
(`fight cau`), on a **60 s cooldown that applies to every change including back to `normal`** —
otherwise berserk would have no downside, since you'd tap out the moment it hurt. Bare `fight`
reprints your current stance without burning the cooldown.

| Stance | Hit | Speed | Defense | Swing | `pow` cost | Stamina a swing |
|---|---|---|---|---|---|---|
| berserk | −3 | −1000 ms | −2 | **4000 ms** | 6000 ms | 6 |
| aggressive | +1 | −500 ms | −2 | **4500 ms** | 6750 ms | 4 |
| normal | 0 | 0 | 0 | **5000 ms** | 7500 ms | 2 |
| cautious | +2 | +500 ms | +1 | **5500 ms** | 8250 ms | 1 |
| pacifist | −1 | +1000 ms | +4 | **6000 ms** | *blocked* | gives 1 back |

**Stamina (2026-12-10).** Every swing, hit or miss, against an enemy, an NPC or a player, costs stamina by stance
(`STANCE_STAMINA` in `fight-beat.js`, spent by `spendSwingStamina` in `stance.js` after the swing's cooldown is set).
Below a quarter of your max you're winded and the swing slows, up to 50% longer at empty (`windedMult`, read by
`swingInterval` and by the client's wind-up). Passive regen only runs while you're idle, so a fight doesn't refill you: berserk
from full is about 13 swings (under a minute) before you're winded, and pacifist is the way to get some back mid-fight. RAM only;
the spend sets `_resDirty` for combat's batched flush.

**Taking something mid-fight (2026-12-10).** In a fight (you have a target, or something has you as its target:
`inFight` in combat.js), eating, drinking, using a consumable or taking a drug goes through `takeInFight`: it
restarts your swing at the full stance interval, and you can take one thing per 12 s (`COOLDOWNS.use_item`).
Out of a fight it's free. A credit chip isn't taken, so it's never charged.

On foot the fight HUD carries a **belt** (`foot-combat.js`): up to four things that help mid-fight hang as small
keycaps off the panel's right edge (a row above it in a view under 720 px wide), taken with a click or keys 1 to 4. The
inventory payload marks them (`fight`: `hp`, `sta` or `both`, from `fightUse` in commands/inventory.js: restores,
or a drug's instant or peak HP and stamina). A press sends `use <item id>`; the count dropping on the next
inventory is the answer, and the belt greys and sweeps for the 12 s. Nothing to take, no belt.

**The slow beat (2026-12-09).** The swing timers went from 3.5 s (you) and 4 s (enemies) to 5 s and 5.5 s, and
every damage roll is multiplied by `beat_damage_scale` (tunable, default 1.4), so a fight takes about as long in
fewer, heavier blows. The numbers live in one table, `client/shared/fight-beat.js`, which `stance.js` and the client's
wind-ups (`fight-feel.js`) both read. What a fight looks like on foot is in
[proposals/fight-feel.md](proposals/fight-feel.md).

**The order of blows (2026-12-17, [proposals/fight-timeline.md](proposals/fight-timeline.md)).** Your attack cooldown
is your cycle. The one on you acts at its midpoint (`foeSlotAt` in `fight-beat.js`), so the order is always you, them,
you, and two blows never land together. One slot a cycle: of everything targeting you, the most overdue on its own
clock takes it (credit: time since its last swing over its interval, plus what was left over last time), and an enemy
slower than you passes now and then. A blow lands when the slot says, not on the next tick: the tick within a tick of
the slot decides it, and `enemyAttackPlayer` waits out the rest; your own beat is timed the same way by the game loop
(`beatDue`), and never lands inside `BEAT_GAP_MS` of a blow on you (`beatHeldMs`). Off the beat (you aren't swinging),
an enemy swings on its own clock, clear of your last swing and the last blow on you. `beatTape` says who acts next and
when, for the `fight_beat` message, the street's wind-ups (`nx`) and mastery's read window (`nextBlowAt`). An NPC
fighting you (`npc._combatTargetId`) is in the same order since 2026-12-18: `foesOn` lists enemies and NPCs on you,
the one slot goes to the most overdue of either, and `npcAttackPlayer` waits for its turn as `enemyAttackPlayer` does.
RAM only: `player._beatSlot`, `player._lastBlowOnAt`, and `_beatCarry`/`_carryAt` on the enemy or NPC.

**PvP on the beat (2026-12-17).** Between two players the first to swing leads (`pvpLead`), and the other's blows land at
the midpoint of the leader's cycle (`pvpHeldMs`), one a cycle: a follower slower than the leader passes a midpoint now
and then, and a faster one is held to the leader's pace. The leader's own beats wait only for the gap after a blow. The
game loop's `beatOnPlayer` lands each on time through `beatDue` and spends the action slot as a fight with an enemy does,
so `pow`, `dodge` and `brace` work in PvP, and a power swing costs its 1.5x recovery there too. The order counts only
while the two target each other (`pvpPhase`); after either stops, the next fight between them starts a new one. Each
sees the other on the tape with their health, as `swing`, `heavy` (they chose Power) or `guard` (Dodge or Brace), never
where they're aiming. `attack <them>` while already fighting them chooses Attack. RAM only: `player._pvpPhase`.

`speed` is a flat **millisecond delta on the swing timer**, not a multiplier and not a per-weapon
term — **there is still no weapon speed in the engine**. `swingInterval(player)` (`stance.js`) is the
single seam a future per-weapon speed would enter.

On foot in GLASS each stance has its own body (client only; it decides nothing). The guard is
`threatBerserk` (chest out, fists low and shaking), `threatAgg`, `threat`, `threatCaut` (covered up) or
`threatPacifist` (hands open, weight back). With fists, berserk throws `atkHaymaker`, aggressive
`atkCombo` (jab, cross, hook), cautious `atkCounter` (parry, then cross), pacifist `atkShove`.

A weapon changes both. `client/game/js/panels/fight-clips.js` is the one table, read for you
(`freelook-view.js`) and for other fighters (`windshield.js`): by weapon class (fists, club, knife,
sword, pistol, rifle, from `paper-doll.js weaponGuard`; a bat is a club) and stance it names the guard
and the swings. Each weapon guard has a stance variant (`guardClubBerserk` … `guardRiflePacifist`:
leaning in or sitting back, berserk rocking fast, pacifist with the weapon lowered), and each class
its own attacks: a two-handed `atkBatSwing` and `atkBatPoke`; `atkStab`, `atkSlash` and berserk's
`atkStabOver`; `atkCut`, `atkThrust` and berserk's `atkCleave`; `atkShoot`, `atkShootRapid`,
cautious's `atkShootAimed` and `atkPistolWhip`; `atkRifleShot`, `atkRifleBurst` and `atkButtStroke`.
The bake packs one texture row a frame so the 1,472 frames fit WebGL2's 2048. A critical on you plays `hitHard` instead of `hit`. Your stance is a
badge on the fight panel in its colour (berserk red, aggressive orange, cautious blue, pacifist pale, normal paper),
which opens the stance row; the coloured frame round the view it replaced is gone (fight-timeline.md). The view jolts
on a blow you land and knocks sideways on one you take, harder for a crit. Reduced motion stops the jolts.

**The fight panel (2026-12-17).** `foot-combat.js` mounts one panel inside the GLASS view (`.fl-root`), never fixed to
the window, so it can't cover the sidebar, the log or the input; the encounter
card and FIGHT OVER stamp (`street-panache.js`) go in with it. Along its top is the tape from `fight_beat`: NOW at the
left, you in yellow and each enemy in red sliding toward it, the one acting next the largest, your token lit while
there's still time to choose. Under it the enemy, your stance badge and the aim, then Attack, Power, Dodge and Brace
with the one your next beat takes lit (the action slot), Flee and Stop, and heat and the combo in one row. Full heat
turns Power into the heat action. Since 2026-12-18 it's brushed steel in both skins (`foot-combat.css`, from the cockpit's
`--osx-steel`), with Brace and Dodge lit amber when the next blow on you is a heavy. The cockpit skin docks it to the
bottom of the monitor (`osiris.css`) and stacks it in a monitor under 720 px; a phone keeps the tape, the enemy and three keys, clear of the
walking ring. With no view, the tape is the text line over the input (`js/fight-tape.js`).

**Whose turn, in the picture (2026-12-17).** The close-up figure's outline says it: an enemy winding up or striking at
you is outlined red, you winding up or swinging yellow, both thicker than the house line; at rest your line carries
your stance's tint (orange berserk to cream pacifist, all in the yellow family), and while somebody acts, the enemies
on you that aren't acting are drawn a little washed out. Fight clips are drawn on twos (12 a second) with the blow's
contact held a moment, a wind-up gets into its load fast and holds it until the blow, and each blow leaves a smear
on the overlay: yours yellow, theirs red. The colours are `TURN_INK` in `gl/house-style.js`; the timing is
`fight-strike.js` `FIGHT_STEP`.

**The impact (2026-12-17).** How a blow looks when it lands is `panels/fight-fx.js`, drawn on the fight overlay at the
blow's contact frame. Every blow gets its sound word slammed onto the part it struck: a white-hot core and shock ring,
tapered speed lines and sparks, the word extruded in the blow's colour with a split-colour ghost for its first beat. A
critical, yours or one on you, gets the impact frame over the whole view (a kill doesn't since 2026-12-18: it got in the way): the picture turns to its negative
for one frame and then to stark ink (`fight-feel.css` `ff-neg`, `ff-ink`), under a halftone in the blow's colour with
ink focus lines closing in, and an inked border. Impact frames are at least 700 ms
apart, and reduced motion drops the flash and the movement. The damage is a slanted plate stamped beside the word, with a
tab saying where it landed (the swing's `combat` message carries `part`), CRITICAL or POWER; blows on you stamp a red
plate low on the side they came from. A miss gets its word and no number. These replace the panel's old pops.

**In a room (2026-12-17).** A fight in a room walked in GLASS gets the same panel, tape and overlay. A room's enemies
come from the zone's own tick, not plugins/streetfoes, so no `street_foes` record reaches the client there; the tape
does instead. The panel builds its enemy from the tape's entry (the one you're fighting, else the one acting next) and
hides when the tape empties or goes quiet for 15 s; your body takes its guard and winds up off it; the overlay draws its
bursts, smears and the hurt edge inside, and since a room's enemy has no street spot, the "!" of the one about to swing
is drawn high in the middle of the view with its name (`fight-feel.js` `tapeTell`).

Stance persists across sessions in `player_flags.combat_stance`, but is read from the **live player
object** (`player.combat_stance`) on every roll — `getFlag()` is a DB round trip and can never live in
a to-hit path, so login is the one place it's fetched. Death resets you to `normal` and clears the lock.

Stance also swaps the **verb** on your swing lines (`tear into` / `drive into` / `strike` / `jab at` /
`clip`) and the miss line. Only the verb clause changes — the damage/part/type spans are byte-identical
across stances, so the client CSS and the `combat` dispatch handler need no stance awareness.

## Your turn: `pow`, `dodge` and `brace`

Each **chooses what your next beat does**: the action slot (`stance.js` `nextAct`/`setNextAct`, `player._nextAct`,
written only through that API). The beat spends it (`combat.js` `takeBeatAct`, called by the auto-attack loops just
before they swing). Choosing prints nothing in the log: the reply is the tape (`fight_beat` with `chose`). Off the beat
(nothing on cooldown) your beat is now, and the choice is taken at once. `attack` puts the slot back; `stop` and death
clear it. All three draw on **one shared 10 s `combat_move` cooldown**.

- **`pow` / `power` `[target]`**: 250 % damage. **It stays chosen**: every beat you're set for one (`combat_move`
  ready) is a power swing, and the beats between are plain. It lands on the beat and costs 1.5× a swing as the cycle
  after it (`queuePowerAttack(player, { beat: true })` marks the flag `'beat'`, and the swing that spends it sets the
  longer cooldown), so the one on you gets its slot halfway through that. Blocked in `pacifist`. Bare `pow` keeps your
  target; a named one routes through `cmdAttack`'s SIFT resolution. The multiplier lands after crit and before the
  head bonus and soak. A crit and a pow render **one** `CRITICAL POWER` badge, never two.
- **`dodge`**: one beat: +5 defense for 5 s **or until the next attack attempt against you resolves**, and the beat
  goes on it, no swing. Then the slot goes back to attack. Blocked in `berserk`.
- **`brace`**: one beat: the next blow that lands on you does half (`BRACE_DAMAGE`, applied to the roll before soak,
  so the wound is halved too), for the same window. The sure half of defence where dodge is the chance. Arming one of
  dodge and brace ends the other.

### Heavy blows, the stagger and the counter (2026-12-18)

So Dodge and Brace are worth picking now and then, an enemy's or NPC's **every third blow is a heavy** (`stance.js`
`HEAVY_EVERY` 3; per foe `flags.heavy_every`, 0 for never). `heavyNext(foe)` says whether the next one is, and
`beatTape` puts it on the tape as intent `heavy`, so it's known a beat ahead. `countBlow(foe)` counts it as it's
thrown (`foe._blowN`, RAM, written only there); the count starts at an offset from the foe's id, so a fight never
opens on a heavy and two foes don't heavy together.

| | Ordinary blow | Heavy |
|---|---|---|
| To hit | `enemy.hit` | +1 (`HEAVY_HIT`) |
| Damage | the roll | ×1.8 (`HEAVY_DAMAGE`), before brace and soak |
| Against a dodge | +5 defence | +5, and 4 more (`DODGE_HEAVY`) |
| Lands on a brace | half damage | half damage, and the foe is **staggered** |

- **The stagger** (`combat.js` `staggerFoe`): the foe loses its next turn. It's `_dazedUntil`, merged with
  `Math.max` as plugins/injury writes it, to one of your swing intervals plus 600 ms, so the tape shows `dazed`.
- **The opening** (`armOpening`/`takeOpening`, `player._opening`, RAM, written only through those): any blow your
  dodge makes miss arms it for 8 s, and your next swing spends it as a **counter**: +2 to hit and ×1.3 damage, ×1.6
  off a heavy (`COUNTER`), after power and before soak. `clearNextAct` drops it. The line is tagged COUNTER.
- The messages carry it: `combat_incoming` has `heavy` and `staggered`, `combat_miss` has `heavy` and `opening`,
  and your swing's `combat` has `counter`. The overlay says HEAVY, BRACED, STAGGER, OPENING and COUNTER
  (`fight-feel.js`).
- `combat_incoming` also has `part`, where the blow landed, and `by`, who threw it (an enemy's instance id, an NPC's
  id or a player's handle). Your close-up figure takes the blow there (`actor-layers.js` `reactAt`,
  [animation-blending.md](proposals/animation-blending.md) "A blow taken").

A dodge or brace that isn't set by its beat (the `combat_move` cooldown still running) is refused when you choose it;
one that a stance change made illegal is a plain swing on the beat. Spending a window lifts no lock: your next beat
comes when your cycle says.

`_powQueued` is still the **one-shot flag** the swing consumes (`takePower`), after every early return, so a swing
that never happened doesn't eat the move. A technique's free power (plugins/mastery) sets it with plain
`queuePowerAttack(player)` and costs nothing extra.

## Contested flee

Walking out of a fight is no longer free. Both directions use the same shape as every other roll here:

```
margin = (fleeRating − 1 − attackerHit) + 2d8−2d8      // the −1 is the cost of turning your back
```

**Player side** — a move gate registered by the weapon plugin (owner `weapon:flee`;
`tests/regress.js` asserts on `getRegisteredMoveGates()`). `fleeRating = effectiveSkill(dodge) +
stanceDefense`, contested by the **toughest thing currently attacking you** (`toughestAttacker`).
"Being attacked" means an enemy/NPC has locked onto you or a player holds you as a PvP target —
deliberately *not* "you are attacking something": you can always walk away from a passive target.

An attempt **costs a full attack cycle** whether it lands or not, which is what makes it interrupt
your attack — the auto-attack loops never get a spare cycle while you're breaking away, so no guard
is needed in the tick. On failure the direction is remembered as `player._fleeIntent` and retried once
per cycle from the gameLoop; the retry moves with `opts.fleeing` so it can't re-enter the gate and
roll twice. Intents expire after 15 s and are cleared by `stop`/`disengage` and by death.

The `flee [direction]` verb (the one the client smartbar has advertised all along, hitting nothing
server-side until now) just routes into ordinary movement — the gate is what makes it cost something.
Bare `flee` picks a random exit.

**On foot in the street** bare `flee` picks none: the roll breaks the fight where you stand (`disengage`, which fires
`fight.broken`), and you walk out yourself. Until it works you're held on the tile, and a step over its edge is refused
without costing you a roll. While an attempt is pending you don't auto-attack, in text or on foot; `attack` drops it.
See [fight-feel.md](proposals/fight-feel.md#one-on-you-and-held-till-you-flee-2026-12-16).

**Mob side** — the same contest, enforced in **`moveEntity`** (`ai-behaviour.js`), the single writer
for every enemy/NPC tile change. It lives there rather than in the AI's `FLEE` node because gating
only FLEE would leave `ROAM`, `PATROL`, and the commute paths free to stroll a wounded enemy out of
the room mid-swing. `fleeRating = flags.flee_skill ?? dodge`. Throttled to one attempt per attack
cycle via `entity._fleeNextAt`.

Only a **deliberate** flee announces a failure ("scrabbles for a way out but can't break away!") —
an incidental roam/patrol step that bounces off the gate stays silent, or a mob you're fighting would
spam the room every time its wander timer came up. The `FLEE` node passes `{ deliberateFlee: true }`
and skips its own legacy `FLEE_DIFFICULTY 6` roll when a player is pressing (that roll now covers only
mob-vs-mob).

`moveEntity` is synchronous and can't await `effectiveSkill`, so the attacker's rating is read from
`player._lastAttackSkill`, stamped by every real player swing. A mob is only ever gated while a player
is actively attacking it, so the value is always present by then.

## Cooldowns

In-memory per-player map (`combat.js`). The **duration is stamped at set time** rather than looked up
at read time, because the attack cooldown is now per-player and variable (stance speed, a power swing's 1.5×)
while the ~8 `isOnCooldown(id,'attack')` readers across `gameLoop.js` and the weapon
plugin have no stance in hand — changing the writer keeps every reader untouched.

| Action | Cooldown |
|--------|----------|
| `attack` | 5000 ms **base**, ± stance speed (4000–6000); ×1.5 after a beat's power swing. It's your cycle: the one on you acts at its midpoint |
| `use_item` | 2500 ms |
| `shove` | 60000 ms |
| `stance` | 60000 ms |
| `combat_move` | 10000 ms (shared by `pow`, `dodge` and `brace`, started on the beat that spends one) |

`clearCooldown(playerId, action)` ends one early. Attacking while on cooldown returns a "still recovering" message. Cooldowns live in process
memory only; they reset on server restart. (The old dead `COOLDOWNS.flee = 4000` entry was removed —
it had no readers, and fleeing now costs an attack cycle rather than its own timer.)

## The swing seam — `registerSwingContributor`

The one place a plugin can see a swing **while it is still resolving** and bend it.
Added 2026-08-13 for the Long Watch's mastery system ([systems-mastery.md](systems-mastery.md)).

Everything else in `combat.js` that a plugin touches is a **field poke** — the injury
plugin maintains `enemy._injuryHitMod` / `_injuryDodgeMod`, the weapon plugin sets
`player._powQueued`, and the engine reads those without importing anything. That pattern
is good at exactly one thing: *intent armed somewhere else, earlier.* It cannot express
**observation**, which a system that learns an opponent over a fight needs.

A **registry**, deliberately, and not a `gatherHook`: `gatherHook` awaits every handler,
so one plugin doing a query inside it would put a DB round trip on every swing in the
game. `senses.js` made this exact call for the movement path — it is why `acuitySync`
exists beside `acuityFor` — and combat is hotter than movement.

```js
registerSwingContributor((phase, ctx) => { … }, 'mastery');
```

**Sync by contract, and stricter than any other contributor registry: may not await,
may not query, may not send.** It runs twice per swing, in both directions.

| Phase | When | Fields read back by the engine |
|-------|------|-------------------------------|
| `'pre'` | before the to-hit roll | `hitMod`, `damageScale`, `critBonus` (outgoing); `hitMod`, `soakBonus`, `negate`, `negateLine` (incoming) |
| `'post'` | after the outcome, **including on a miss** | nothing — this phase is for observing |

`ctx` always carries `kind` (`'outgoing'` / `'incoming'`), `player`, `enemy` and
`lines[]`; `'post'` adds `hit`, `margin`, and on a landed swing `damage`, `impacts`,
`critical`.

Three things worth knowing before you use it:

- **`'post'` fires on a miss.** That is the whole reason this is not built on
  `registerDamageObserver` — those answer "a wound happened" and never see a swing that
  missed. A system reading an opponent learns as much from the swings that miss.
- **`negate` is separate from `hitMod` on purpose.** A technique that steps inside the
  arc is a *stated outcome*; expressed as a large negative `hitMod` it would silently
  fail against a high-`hit` enemy, the exact opposite of what such a technique is for.
  The attempt already rolled, in the plugin, before it set the flag. A negated swing
  must also set `negateLine`, or it prints the ordinary miss text and reads as luck.
- **`soakBonus` is read at the moment the blow lands**, not baked into `player.soak`.
  `player.soak` is a cache rebuilt on equip/login; a timed brace written into it would
  need invalidating on every path that can end one, and one missed path leaves a player
  armoured forever.

Prose goes in `ctx.lines[]` and the engine appends it to the message it was already
sending — a `sendToPlayer` from a contributor is N websocket writes inside the tick's
enemy loop. With nothing registered the seam allocates nothing and costs one `Map.size`
read; `tests/regress.js` layer 1h2 asserts that, plus that a throwing or `async`
contributor degrades to "your technique does nothing" rather than breaking combat.

## Enemy AI & the combat tick

The 1-second tick (`gameLoop.js`, raw `setInterval`, deliberately not on the scheduler) drives all
enemy behaviour:

1. **Acquire:** an untargeted `aggressive`/`territorial` enemy picks a random player in its zone.
2. **First-strike delay:** if the enemy's `flags.first_strike_delay_ms` is set, it hesitates that
   long after aggro before its first swing (flavour for skittish/lumbering enemies).
3. **Attack pacing:** `enemyAttackPlayer` swings when the order of blows says (`enemyBlowWait`, above under the slow beat): at the midpoint of the player's cycle, one of whatever's on them per cycle, the most overdue against `enemy_attack_interval_ms` (tunable, default 5500 ms); off the beat, on its own clock, never inside `BEAT_GAP_MS` (1600 ms) of the player's swing or the last blow on them. The old `stat_agi`-derived interval is gone.
4. **Auto-retaliate:** if the player survives and is off attack-cooldown, they automatically swing back
   at the attacker.

> **Known issue** (see the QA report): `handlePlayerDeath` has no re-entrancy guard, so two same-tick
> lethal hits can run respawn twice. (`combatTargetId` tracking and retaliation focus-lock are now fixed.)

### On foot in GLASS: range, not the zone roll

A player walking in GLASS (`_onFoot`) is never picked by the zone's threat roll, the hardcoded fallback or a graph's `ACQUIRE_TARGET`. `registerAggroGate` in `combat.js` takes them out, and `zoneAggroAllowed(enemy, player)` is the test every one of those pools runs. The gate belongs to plugins/streetfoes, and that plugin decides when a fight starts on foot:
1. An enemy sees you inside a short range.
2. It walks at you.
3. It gives up if you get away inside a grace time; otherwise it reaches you and sets `targetId`.

From there it's this tick, unchanged. The numbers are `STREETFOE_TUNE`, and the states are in [the plugin's README](../plugins/streetfoes/README.md).

The swing and the damage stamp a beat on the enemy (`foeBeat`: `atk` in `enemyAttackPlayer`, `hit` where an enemy's hp drops, `die` in `removeEnemyInstance`), and a 3D view plays it as a clip. An enemy removed with hp 0 is kept in `fallenEnemies` for 8 s, so its fall can play. Both are RAM only and decide nothing.

## On kill

`playerAttackEnemy` resolves loot via `resolveEnemyLoot` (per-entry `weight` is a 0–100 percent roll;
`qty` may be a `[min,max]` range). `resolveAttack` (weapon plugin) then:

- creates a corpse via `createCorpse()` ([world.js](../server/engine/world.js)) carrying the enemy's
  `butcher_table`/`butcher_difficulty` (1h expiry),
- inserts each loot drop into `player_inventory` under the **corpse id** — loot stays ON the corpse
  until a player loots it via the loot GUI (`loot <corpse>` or the corpse link),
- broadcasts a zone kill event with a clickable corpse link, and emits `enemy.killed`
  (or `enemy.attacked` on a non-lethal swing) — quest objective tracking hangs off these.

`xp_reward` and `credit_reward` no longer apply — enemies grant no direct XP or credits on death.
(Advancement comes from *using* skills: IP earned per skill use, and 1 XP per IP — see
[systems-economy.md](systems-economy.md). A future quest reward could grant XP directly via `grantXp`,
but the `enemies.xp_reward` column is not that path.) Both fields are dropped from the dev panel and
no longer read by the engine; the columns linger in the DB but are vestigial.

> Looting an **empty-but-butcherable** corpse dispatches the `BUTCHER` Action straight into the
> [butchering plugin](plugins.md) (the coupling is purely through the action registry). The `loot`
> command also falls back to looting a **sleeping or offline player** in the zone via
> `cmdLootCorpse`/`resolveCorpseOrPlayer` (see below).

### Looting a sleeping player (Deception-gated)

`cmdLootCorpse` selects `offline_sleeping` targets and, when the target is `sleeping || offline_sleeping`,
routes through `attemptSneakyLoot`. If any **awake witnesses** are present (`getZonePlayers`, excluding
self / target / other sleepers) the deed is broadcast and gated on `skillCheck(player, "deception", 4 + 3 × witnesses.length)`
(with `awardSkillUse`); failure aborts with an emote and does **not** open the loot view. With no
witnesses it proceeds silently. This is the sneaky-loot seam the future Crime System will own.

## Skill gain from combat

On **every swing — hit or miss** — `resolveAttack` awards weapon-skill use. The `weapon_skill` tag is
the combat skill id directly (`fists` / `blades` / `clubs` / `firearms` / `science`, validated with a
`fists` fallback via `weaponSkillId()`), so the skill the weapon declares is the skill that trains.
Defending trains **Dodge**: `enemyAttackPlayer` / `npcAttackPlayer` / `pvpSwing` award the defender
Dodge on **every miss**. `awardSkillUse` (`skills.js`) rolls for a 1-IP award via `awardIp` — best odds
when the check is close (margin ≈ 0) and falling off with the **absolute** margin, so barely-*failing*
trains you nearly as well as barely-winning.

## Status effects

[effects.js](../server/engine/effects.js) defines `bleeding` (−2 HP/tick), `burning` (−5 HP/tick),
`irradiated` (+2 RAD/tick), `corroding`, `choking` (−4 STA/tick, then −2 HP/tick once winded),
`food_poisoning`, `stunned`, `rested` and `sense_overload`; plugins register their own. `tickEffects()`
runs every second from the game loop. Live callers include the ashfall hazard, acid rain, the cooking
food-safety rules, and — through `rollWeaponStatus` — any weapon with an authored `status_chance`.

### …on an enemy

An effect reaches a mob only if its registration declares a **`mob` handler**:

```js
registerStatusEffect({
  name: 'burning', label: 'Burning',
  onTick(player) { … },                                    // the player half
  mob: (e) => ({ min: 3, max: 6, damageType: 'fire',       // the mob half
                 message: `${e.name} is burning.` }),
});
```

Three things about that split are load-bearing.

**`mob` is a separate function, not `onTick` duck-typed.** Most `onTick` bodies write player-shaped
fields — stamina, radiation, `_foodPoisonHp`, an episode handler that puts vomit on your clothes —
and a mob has none of them. Running `onTick` against an enemy instance would half-work, silently.

**`mob` returns an INTENT and applies nothing.** Writing `enemy.hp` by hand skips the part roll, the
typed soak, the damage observers injury hangs off, and the loot/removal path on death. So the
handler describes the damage and `gameLoop`'s enemy pass routes it through `applyStrikeToEnemy` — the
one function allowed to hurt a mob. That also keeps `effects.js` free of any import from combat.

**No `mob` handler means the effect does not exist for enemies**, and `rollWeaponStatus` refuses to
apply it rather than parking it in the mob's status list to count down and do nothing. That precise
bug is what `food_poisoning` shipped with for months.

Today `burning` and `bleeding` are the two mob-capable effects. State lives in the same `statuses`
array every enemy instance has always carried; the room's Hostiles line shows the labels
continuously, while the tick's own line is throttled to the first beat and every fourth after it.
Attribution rides on the status (`applyEffect(…, { source: playerId })`), so a mob that burns to
death credits the kill, spawns the corpse and emits `enemy.killed` exactly as a swing would — and the
source is resolved fresh each tick, because whoever lit it may have logged out since.

## Player death

`handlePlayerDeath` (`gameLoop.js`) full-restores the body (HP/sanity to max, hunger/thirst to 100,
radiation 0), clears sleep, moves the player to `anchor_zone` (default `zone_start`), and broadcasts a
randomized clone-vat death message. Skills/IP live in separate tables and are untouched — death costs
you the run, not your progress.

## Client message contract (combat & loot)

The server→client protocol has no schema; this is the contract for the combat/loot messages.

**`fight_beat`** (`combat.js` `sendFightBeat`, sent when the tape changes: your beat, a blow on you, a slot decided,
a choice): `{ now, cycle, you: { at, act, ready }, foes: [{ id, name, at, intent, hp, hm, on? }] }`. Times are server
ms; `intent` is `swing`, `heavy` (its next blow is a heavy), `wait`, `dazed` or `down`, and for another player (`pc: 1`, id their handle) `swing`, `heavy`
or `guard`, with their street token `tk`; `np: 1` marks an NPC; `hp`/`hm` are the foe's health and its most; `on` marks the one
you're fighting; the one acting next comes first. A choice's reply is one with `chose`. The client counts it down as a
line over the input (`js/fight-tape.js`) where no 3-D view draws the fight; in the view the panel draws it and lights
the chosen key (`footCombatBeat`). In a room it's the only word of the fight: the panel's enemy and health, your guard
and the overlay all come off it there (`freelookTape`), and outdoors so does a fight with another player.

**Canonical vitals rule:** any message that mutates player vitals carries them in a nested
`player_update` object, and the client applies it uniformly via
`Object.assign(state.player, msg.player_update)`. Do **not** send flat top-level vitals fields
(`hp`, `sanity`, …) on a new message — `combat_incoming` used to (carrying flat `hp`/`hp_max`) and
was realigned to `player_update: { hp, hp_max }`. Follow the canonical shape for anything new.

**The output pane must not get denser.** Auto-attack already prints a line every 2.5–4.5 s, so
stance, `pow`, `dodge`, and flee were built to **never add a line**. They decorate a line that already
exists, replace the swing line for that cycle, or live in the HUD. This works because all of them
consume your attack cycle: a flee attempt, a dodge or a brace prints *instead of* the swing you'd have had, and
choosing one prints nothing: the reply is the tape (`fight_beat`).
Three fields on `combat` carry it:

- **`player_update`** — the `combat` handler applies it the same way `combat_incoming` does. Stance
  rides `player_update.combat_stance` to the HUD chip (`#stance-chip` / `#stance-chip-m`, both
  driven from `updateVitals`), so it is never re-announced in the pane. The chip is **hidden while
  the stance is `normal`** — the default and the no-op — so it only appears once you've actually
  committed to something. The mobile chip hides its whole `.mob-bar-row`, or an empty row is left.
- **`progressMs`** — attaches the existing `attachInlineProgress` countdown bar (the one butchering
  uses via `emote`'s `butcherMs`) to the dodge window and the wait for the next flee attempt.
- **`noRefresh`** — suppresses the debounced area-pane `look`. A line that changed nobody's HP
  (stance, dodge, a failed break-away) shouldn't repaint the room.

A spent dodge window decorates the *incoming* line rather than adding one: `— you slip aside` on a
miss, `(guard broken)` appended on a hit. An expired window prints nothing.

**Corpse links on a kill:** a `combat` message with `killed: true` puts the clickable corpse link in
its own `corpseLink` field (never embedded in `message`). The client renders `message`, then appends
`corpseLink`. Both the PvE (`resolveAttack`) and PvP (`offlineSleepSwing`) kill paths follow this.

**`player_death` has two variants.** The normal death (`gameLoop.js` `handlePlayerDeath`) carries
`{ message, respawn_zone, player_update }`. The offline "murdered in your sleep" wake path
(`index.js`) sends `{ message }` only — no `player_update`. This is intentional: the woken player
receives full state on their next `look`/reconnect, and the handler guards on `msg.player_update`
before applying it. `respawn_zone` is currently emitted but read by no client handler.

## Player baseline

New survivors start with every stat at **1** (raised further with XP via `raise`) and a flat **40 HP**
(`hp_max`). The migration floors all existing characters' stats at 1 and resets 100-HP characters to 40.
