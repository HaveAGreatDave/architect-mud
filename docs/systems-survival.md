# Survival Systems (As Built)

Hunger, thirst, radiation, mutations, drugs, buffs, sleep, and the status-effect framework. Documents
what the engine actually does today. Primary files: [gameLoop.js](../server/engine/gameLoop.js),
[apartments.js](../server/engine/apartments.js), [drugs.js](../server/engine/drugs.js),
[mutations.js](../server/engine/mutations.js), [effects.js](../server/engine/effects.js),
[commands/inventory.js](../server/engine/commands/inventory.js) (`use`).

## Hunger & thirst

Driven by `resourceTick` (`gameLoop.js`), which runs once per real minute via the scheduler. Each awake
player accumulates the **game**-minutes elapsed this tick (`getTimeScale()`, carried fractionally in
`player._gmAccum`) into `_thirstAccum` / `_hungerAccum`, and whole points drain off those — so the
pacing below is in **game** minutes and scales with the game-speed knob:

- **Thirst:** −1 every 3 game-minutes (`THIRST_DECAY_INTERVAL_MIN = 3`) → ~5 game-hours from full to empty.
- **Hunger:** −1 every 4 game-minutes (`HUNGER_DECAY_INTERVAL_MIN = 4`) → ~6.7 game-hours from full to empty.

### Sanity has no bar either — and no honest prose

**The sanity bar is hidden by default too, for the opposite reason.** Hunger and thirst lost their bars and *gained* plain banded lines that tell you exactly how hungry you are. Sanity gets no such replacement, deliberately: people losing their minds do not get a readout, and a reliable narrator would defeat the system it narrates. The **symptoms are the interface**, and they are built to be deniable — a whisper you might have imagined, a person who might have been there, a line somebody might actually have said.

`condition` still reports the Cool penalty ("rattled"), which is honest without being a gauge — the same deal temperature has always had.

The ladder is staggered *inside* the bands rather than aligned to them, so learning one threshold does not hand you a diagnostic, and each rung is **harder to verify than the last**:

| Sanity | Symptom | Can you check it? |
|---|---|---|
| < 50 | whispers (`.msg-dread`) | Yes — it is visibly its own channel. The one honest symptom. |
| < 42 | **misattributed speech** — someone genuinely in the room says something they didn't | Yes: ask them. |
| < 25 | phantoms — a person who isn't there at all | Yes: swing at them ([phantomWhiff](../plugins/trip/README.md)). |
| < 18 | **disembodied voices** — a name with nobody attached, from elsewhere in the world | Not in the moment. |
| < 12 | the room itself warps (`setRoomTransform`) | Nothing left to cross-reference. |
| < 7 | **dissociative episode** — the room stops being anywhere at all | No. |

**Dissociation** reuses the *sleep* machinery down to the `dream` templates, because an episode and a dream are the same place and a second implementation would mean a second set of wake paths to leak through. Same mind/body split: `current_zone` becomes the dreamscape while the body stays in the real room's occupant set — vacant, visible, lootable, killable. Rare and self-limiting (6 %/min, 12-minute cooldown, 1–2½ real minutes), never in combat, never while asleep.

> **The wake paths are the whole risk** — a missed one strands a player in a zone deleted under them. All five funnel through `endDissociation` (idempotent, so death and logout call it unconditionally): the episode's clock, sanity recovering, death, logout, and `wake`. And a dissociating player takes the **same `DREAM_VERBS` allowlist** a dreamer does — that gate is about standing in a transient room, not about sleep, and `drop` inside one orphans the item in the DB forever. See [systems-dreams.md](systems-dreams.md).

**On the voices.** [voices.js](../plugins/sanity/voices.js) emits through the *exact* wire format real speech uses — `formatChitchat`'s inline `style="color:var(--yellow)"` span for NPCs, `cmdSay`'s plain-text `say` payload for players — byte for byte, with no speaker id and nothing added. `sendToPlayer` is a unicast over the same `broadcast()` a room message uses and carries no zone, so the payload is indistinguishable from one the whole room received. The regression suite asserts the forgery against the real `formatChitchat` output, because the two formats it copies live in files that know nothing about it and could be "tidied" without anyone noticing on screen for weeks.

It never invents a speaker: misattribution uses somebody actually standing there, and disembodied voices use a real NPC who is provably elsewhere. A hallucination you cannot investigate is just noise.

### Reading hunger and thirst without a bar

**Hunger and thirst are off the HUD by default** (still one click away in the vitals edit mode, which already supported per-row hiding). Body temperature has never had a bar — you read it from `condition` and from banded prose — and hunger and thirst were the inconsistency, not the rule. A number also invites you to top up at 79 *because you can see 79*; prose makes eating a response to your own body instead of a chore against a gauge.

What replaced them lives in [appetite.js](../server/engine/appetite.js), and it is not the old warning with more words. The old implementation was one band each, fired **every single minute**:

```js
if (hunger > 0 && hunger <= 20) messages.push('You are very hungry.');
```

That is nagging, not information — it trains a player to skim past the one line that matters, and it left the entire 20-point runway to starvation undifferentiated. Three rules replaced it:

1. **Bands are unequal** — wide and silent at the top, narrow at the bottom. Danger is at zero, so that is where the resolution belongs.
2. **Cadence is the severity signal.** Repeat intervals tighten as the band worsens (hunger 35 → 22 → 14 → 8 → 4 game-minutes; thirst runs harder throughout because it drains faster and kills twice as fast). Urgency is *felt* in the rhythm, not only stated in the words.
3. **Crossing is an event.** Falling into a band speaks at once; sitting in it repeats on cadence; climbing out is silent **except** out of the two worst bands, where one line confirms you fixed it.

At **zero** the flavour goes quiet entirely and the damage line owns the moment — `Starvation is taking its toll. (-1 HP)` already fires every minute and says everything the flavour would. Two systems narrating one moment is exactly how the first draft reached four lines a minute; a full simulated starvation run went from **235 lines to 38** across seven game-hours.

**Satiation** is the half that never existed. `digestive_load` has always been there — eating adds `restoreHunger × 0.175` (was ×0.7 before the 2026-08-01 4× slowdown) — but its only feedback was eventually needing the toilet, so a full stomach was a state the game could not express and portion sizes were unlearnable. Eating and drinking now report **where you ended up** rather than what the item was worth (`satiationLine` / `slakeLine`), which is the one thing a bar never could: how *full* you are, rather than how empty. The old `+20 Hunger.` receipt is gone; cooking's own quality line ("*Masterful, this one.*") still carries how good the meal was.

At ≤20 the player is warned ("very hungry/thirsty"). At 0:

- **Starvation:** −1 HP/min while hunger is 0.
- **Dehydration:** −2 HP/min while thirst is 0 (thirst kills faster, matching the decay pacing).

Both can reduce HP to 0 and trigger `handlePlayerDeath`. Restored by consumables (see **Buffs** below)

**What deprivation costs before it kills you** (`condition.js` + `gameLoop.js`):

| Meter | Stat penalty (`statPenalty`) | Stamina recovery (`deprivationRegenMultiplier`) |
| --- | --- | --- |
| Hunger ≤20 / ≤5 | Brawn −1 / −2 | ×0.75 / ×0.5 (×0.25 at 0) |
| Thirst ≤20 / ≤5 | **Endurance** −1 / −2; Brains −1 at ≤5 | ×0.7 / ×0.45 (×0.2 at 0) |

Thirst used to cost **Cool**, which was a pun rather than a symptom. It now costs Endurance —
the documented headline effect of dehydration — with the cognitive hit held one band later. The two
multipliers stack but are floored together at `DEPRIVATION_FLOOR = 0.2`, because `gain` is floored to
an integer and the raw product would round a resting player's recovery to zero.

**Endurance drives both maxima and the refill rate.** `maxHpForEndurance` (base 40, +2/point) and
`maxStaminaForEndurance` (base 100, +4/point) in [ip.js](../server/engine/ip.js), plus
`enduranceRegenMultiplier` in gameLoop (END 5 baseline, ±8%/point, clamped 0.6–1.4). The regen
multiplier reads through `effectiveStat`, which is what makes dehydration's Endurance penalty land
somewhere the player feels it. Both maxima are reconciled against `stat_endurance` **on login**
([index.js](../server/index.js)), so existing characters self-heal with no migration script.
and partially by sleep economics.

### Food that was simply off (`status_chance`)

66 food items authored `status_chance: { food_poisoning: … }` at rates from 0.05
to 0.9 and **nothing had ever read it**. It is now read, but for **9 of them** —
and the exclusions are the whole design.

food_poisoning already has four paths (spoiled, raw, deliberately rare, botched
cook). This is the fifth, confined to what those cannot reach:

| tag | verdict | why |
|---|---|---|
| `needs_cooking` | **excluded** (31 items) | the rate describes eating it RAW, which `sick` owns. Rolling it after a good cook meant a properly cooked steak still poisoned you 60% of the time — cooking barely helping |
| `perishable` | **excluded** (26 items) | spoilage is modelled properly by freshness; a *fresh* onion at 10% is noise on top of a system that already works |
| neither | **live** (9 items) | a tin, salt fish, dried fungus, a jar of rub — goods that can be neither raw nor spoiled. Old stock in a city with no inspectors is exactly what nothing else models |

Rolled **only when nothing has already made you ill**, breaking after the first
affliction: poisoned twice by one mouthful is a bug, not a gradient.

The 57 excluded values are now inert. They are left in place deliberately — they
record how dangerous each thing is raw or spoiled, which is real authoring, and a
future pass could use them to GRADE those routes instead of the flat severity
they apply today. Weapons use the same tag through a different door — see
[combat.md](combat.md#status_chance--the-tag-that-finally-does-something).

## Radiation

Range 0–100. Three sources/sinks:

- **Irradiated ground** (`irradiatedGround` + `minuteTickFn`, `gameLoop.js`): exposure is driven by
  the tile, **not** by entering it — standing anywhere whose `radiation` zone tag is `> 0`
  (`zones.flags.radiation`, 0–100, read via `getZoneRadiation()` in `engine/zone-tags.js`), or on a
  transient `flags.void_crossing` room, trickles **+1 RAD every 10 minutes** and **suspends the
  wash-out below**. Radiation ≥25/≥40 also floors the zone's inferred danger to high/lethal
  (`engine/danger.js`).
- **Natural decay** on clean ground (`minuteTickFn`): −1/min normally, **−2/min while hydrated**
  (the `hydrated` buff). A `player_update` is pushed to the client whenever radiation crosses a
  multiple of 10.
- **`irradiated` status effect** (+2/tick) — defined but nothing applies it (see **Status effects**).

Sustained radiation feeds the mutation system.

## Mutations

Sustained radiation feeds the mutation system, which has **its own doc** as of the 2026-08 rework:
**[systems-mutations.md](systems-mutations.md)** is authoritative. The summary here is the survival
system's view of it only.

- **Trigger:** the mutations plugin's `tick.minute` hook walks every online player; for anyone with
  `radiation ≥ 40`, `checkMutationTrigger` rolls a **5% chance per minute** to grant one eligible
  mutation (radiation ≥ the mutation's `radiation_threshold`, not already owned).
- **Expression:** every carried mutation has an expression of 1-100 rolled once at grant, and every
  contribution it makes is scaled by it. Radiation mutations cannot roll above 84 — the top of the
  ladder belongs to Wildblood mutagen.
- **Effects are derived, never baked.** Nothing is written to `players.stat_*`; contributions are
  netted at read time by `effectiveStat`, `acuitySync` and the armour contributor chain.
- **Visibility is derived too**, from expression against the mutation's `visibility_class`.
  `players.visibly_mutated` survives as a write-through cache of "would a stranger notice", and is
  **no longer a one-way latch** — clinic treatment can bring it back down.
- **The outcast mechanic:** in zones flagged `custodian_controlled`, an `obvious` body gets hostility
  text on look; `extreme` gets the turret line even in an unarmed zone. Where the zone has
  `has_turrets`, `describeZone` fires for 6–14 damage on an 8-second per-player cooldown (floored so
  it can't kill).
- **Radiation resets to 0 on death. Mutations do not.** That asymmetry is the point: rads are a
  condition and a mutation is a consequence.

## Drugs & addiction

[drugs.js](../server/engine/drugs.js), invoked from `use`/`inject` when the item joins to a row in
`drugs`. Dev-panel editable, cached at boot.

### Connecting to it

The cache is indexed twice — by drug id (`getDrugCache()`) and by the item the drug sits on. Ask
"is this item a drug?" with **`drugForItem(itemId)`** or **`isDrugItem(itemId)`**, which are
**sync by contract**: they are called from per-item loops and from the witness path, so neither may
ever become a query. Before they existed, six callers each wrote their own
`JOIN drugs d ON d.item_id = i.id`, and surveillance spent a round trip per given item asking a
table the process was already holding.

Five signals reach the rest of the game. Two fire at the dose — the `drug.used` hook (any drug with
a `hallucination` block; the trip plugin's entry point) and the `player.drugUsed` event (used by
smoking, cannabis, intoxication, gossip, mis and surveillance) — plus the `drug.overdose` hook. The
other two are the arc *after* the dose:

- **`drug.addicted`** `{ player, drug, drugId, addiction }` — the dose that latched dependency.
- **`drug.withdrawal`** `{ player, drugId, phase, severity }` — fired on the **beat**, never per
  minute. Severity drifts every tick, so a per-tick event would wake a subscriber sixty times an hour
  and make it debounce a clock it cannot see; the engine's own phase map is already that debounce.
- **`drug.cleaned`** `{ player, drugId, stillAddicted }` — the mods are reversed and the arc is
  over, whether that came from re-dosing or from riding it out. `stillAddicted` is how you tell.

⚠ Subscribe to these rather than polling `getDrugStatus()` on a tick — that is a query per player,
and the engine already knows every one of these moments at the point it computes them. The `effects` JSON is one schema with all sub-blocks
optional; a flat object with none of the structured keys is treated as an `instant` block (back-compat
for pre-existing drugs). Per-drug state lives in `player_drug_state` (`doses_in_system`, `times_used`,
`is_addicted`, `active_until`, plus `tolerance` and `addiction`).

- **`instant`** — one-shot, clamped stat deltas (`hp`, `sanity`, `hunger`, `thirst`, `radiation`,
  `horniness_increase`). Restoring `hunger`/`thirst` applies `digestive_load`/`hydration_load` via
  `foodLoad`/`drinkLoad`, exactly like the `consumable` path. **These are permanent — the body absorbed
  the dose — and never reverse** (unlike `phases` buffs). This is the split that makes collapsing the two
  a mistake: the ledger would *refund* an hp cost on comedown.
- **`onset_seconds`** — how long the dose takes to HIT. `0` (default) = instant snap (the cocaine-type).
  `>0` defers the **whole `instant` block AND the hallucination trigger** to land after N seconds via
  `tickOnsets()` (1s loop, sibling to `tickDrugs`) — pushed onto `player.pendingOnsets`, cleared on death.
  So most drugs "come on" instead of snapping, and a trip's come-up rides with the drug. The come-up ramp
  of a *buff* still lives in `phases.comeup_scale`; `onset` is only the deferral of the one-shot hit.
  Optional `comeon_message` (shown at use) and `onset_message` (shown on landing) narrate it.
- **`phases`** — phased effects over time (come-up → peak → comedown), pushed onto `player.activeDrugs`
  and advanced by `tickDrugs()` in the 1s loop. `peak_mods` holds buff deltas (`stat_*`, `hp_max`,
  `sanity_max`) applied through the **reversible modifier ledger** in
  [statmods.js](../server/engine/statmods.js) — buffs are scaled per phase by `comeup_scale`/
  `comedown_scale` and **cleanly reversed** on expiry (the ledger never bakes a buff into a base stat).
  `*_regen_per_sec` keys in `peak_mods` are per-second drip regen (fractional accumulator, like
  heal-over-time). Optional `comeup/peak/comedown/end_message` lines narrate each transition.
- **`comedown_mods` — when the comedown is its own event, not less of the peak.** Absent (every drug
  that shipped before it) the comedown stays a scaled copy of `peak_mods`, so nothing changed for any of
  them. It exists because a **hangover is not the negative of being drunk**, and the only way to author a
  different comedown used to be a negative `comedown_scale`. ⚠ That inversion works — `scaleMods` just
  multiplies, so `stat_cool: +3` really does become `−2` — and it is a trap twice over: it flips **every**
  key, so a peak that dulls you hands back `stat_brains: +1` in the morning, and an inverted
  `*_regen_per_sec` drip is **capped by the engine on the way up** (at `<stat>_max`) and **floored only at
  zero on the way down** — a −0.6/sec sanity bleed across a 45-minute comedown is −1600 sanity. Author the
  comedown outright instead.
- **Every authored line takes a string OR a list.** `comeup/peak/comedown/end_message`,
  `onset_message`, `comeon_message`, `take_line`, every `withdrawal.stages` beat and
  `overdose.message` all go through **`pickLine()`**, which rolls a list and passes a string
  through untouched. These fire on a schedule — a regular smoker sees the same peak line several
  times a day — and prose read for the fortieth time stops being read at all, which matters because
  these lines are the only place most drugs ever say what they are doing. ⚠ Non-strings in a list
  are **dropped, not stringified**: a `null` left behind by an editor would otherwise print the word
  "null" at somebody's peak. The dev-panel editor renders these as textareas, one line per variant,
  and **saves a single line back as a string** so nothing already authored changes shape.
- **The stat effects describe themselves** ([drug-feel.js](../server/engine/drug-feel.js)). Every
  drug moves stats and none of them ever said so: you could ride a peak that took five off your
  reflexes and the only evidence was that you started missing, which reads as bad luck rather than
  as the pill you swallowed. `feelText()` takes **the block the engine is about to apply** and
  describes it in the body's own words ("Your hands arrive a little after you send them"), at each
  phase change and on the come-up. Derived, never authored beside the numbers — so all 39 rows got
  it at once with no content edit, a retuned drug re-describes itself, and a **spliced compound**,
  whose mods nobody could have written prose for, describes itself too. Three magnitude bands per
  direction, the three biggest movers only (six sentences in one beat reads as a status screen),
  and **deterministic**: the line *is* the band, so a player can learn the difference between "a
  little after you send them" and "the whole of it". Resources the HUD already draws a bar for —
  `hp`, `sanity`, `hunger`, `thirst` — deliberately get no sentence; the number moved on screen.
  ⚠ **A stat a drug moves with no sentence for it is a build failure** (`drugs` regress +
  `drugfx:smoke`) — the same rule mutations ended up with, for the same reason.
- **Laced consumables** (`tags.laced_drug` + optional `tags.laced_potency`) — any **consumable** item
  (a drink or food, not a `drug`-type item) can carry a drug that fires when it's used: the consumable
  path applies the item's own restores, then calls `useDrug(laced_drug, { potencyMult: laced_potency,
  skipInstant: true })`. `skipInstant` runs the drug's *systemic* effects (the meter via `player.drugUsed`,
  phases, overdose) but **skips its instant resource block**, so the drug's restores don't double the
  item's. This is the general "drugged drink/food" path. **Alcohol** is its first user: `drug_alcohol`
  (`flags.alcoholic`) is one shared drug — beer is a drug item linked to it; the bar drinks are laced
  consumables at per-drink `laced_potency` — so all drinks share one BAC pool, tolerance and
  alcohol-poisoning OD. A non-alcohol laced item just points `laced_drug` at any other drug.
- **Route of administration** (`opts.route` — the verb that delivered the dose: `use`/`inject`/`eat`/
  `drink`/`smoke`) — `useDrug()` owns the `ROUTES` table and multiplies `onset_seconds` by `route.onset`
  and dose strength by `route.intensity`. Injecting collapses the come-up and hits harder; eating stretches
  it and softens it. The accelerated routes (`inject`, `smoke`) are **gated on a drug flag**
  (`flags.injectable`, `flags.smokeable`) and silently fall back to neutral otherwise, so **a drug with no
  route flags behaves exactly as it did before this existed**. Route intensity feeds `intensityMult`
  (effects + dose weight); batch potency stays separate in `potencyMult` so the "this batch is strong" tell
  still reports the *cook*, not the needle. Every `cmdUse` caller passes its verb; `finishConsume` can't see
  the original verb, so the `consume` plugin supplies `route` in `extraOpts` from its category.
- **Tolerance** (`tolerance` block) — each dose raises `player_drug_state.tolerance`; it recovers lazily
  off `last_used_at`. Potency (locked into the active-drug entry) is `1 − tolerance × max_reduction`,
  scaling phased buff magnitude, hallucination intensity **and the stimulant fatigue relief** (below).
  Recovery is measured in **game** seconds (every site multiplies elapsed real time by `getTimeScale()`),
  and an undeclared rate falls back to `TOLERANCE_RECOVERY_PER_SEC` — **three game days** to shed a full
  habit, on the same axis as the fatigue curve. This was `1/3600` (one game *hour*), which quietly made
  tolerance meaningless for every drug that didn't override it: nobody held one long enough to feel a
  dulled high, and the relapse law had nothing to take away. `ADDICTION_RECOVERY_PER_SEC` is deliberately
  **twice** that span — dependency outlasts tolerance, and that gap (still craving it, no longer able to
  survive it) is the trap. The uppers override to ~1 game day so a stimulant habit is reachable inside a
  single bender.
- **Differential tolerance — the gap that kills a veteran.** `tolerance` is the **felt** one (dulls the
  high); **`player_drug_state.tolerance_lethal`** is the one that raises the overdose ceiling. They are
  separate because real tolerance is: euphoric tolerance builds fast, respiratory tolerance builds slowly
  and never fully, and the widening gap between "enough to feel it" and "enough to kill me" is what kills
  long-term users. Lethal gains at `LETHAL_TOLERANCE_GAIN_RATIO` (0.4) of the felt rate and fades at
  `LETHAL_TOLERANCE_RECOVERY_RATIO` (0.5) of it — **slow in, slow out** — so a deep habit is precarious
  rather than comfortable, and the relapse law bites from both ends. Both halves decay through the single
  `decayTolerances()` helper, so no caller can drift. Per-drug override: `tolerance.lethal_gain_ratio` /
  `lethal_recovery_ratio`; a psychedelic that can't stop your breathing should set the gain ratio to **0**.
  **The margin is surfaced in `habits`** (`toleranceGap` at 0.25 / 0.5) in the body's own words — a habit
  that silently narrowed your survivable dose would be a trap, not a system. Existing rows start at 0,
  which is the safe direction: a ceiling that has to be re-earned, never free headroom.
- **Overdose = death** — the ceiling is **`overdose_threshold × (1 + tolerance_lethal × 1.5)`**, computed
  from the **lethal** tolerance carried *into* the dose (post-decay, pre-gain). `classBurden` reads the same
  half for a cousin's ceiling — it is a question about what the body survives, not what it still feels. Tolerance therefore buys real headroom — and
  losing it takes that headroom away, which is the **relapse law**: a habit dose that was routine at peak
  tolerance becomes lethal once time clean has burned the tolerance off. When `doses_in_system` reaches that
  ceiling and `effects.overdose.lethal` is set, `useDrug()` returns `overdose_death` and `cmdUse` runs the
  full `handlePlayerDeath` path (corpse + vat respawn), clearing any active buff/trip. Non-lethal overdose
  keeps the legacy burst-penalty behaviour. `tickDrugDecayAll()` clears `doses_in_system` on a **half-life**
  (sheds `CEIL(doses × 0.25)` per minute once past `active_until`, so a heavy load falls away fast and the
  last trace still terminates at zero on the integer column).
- **Addiction & withdrawal** — `addiction` accumulates per dose (`withdrawal.addiction_per_dose`, default
  the misleadingly-named `addiction_chance`, which is an **additive step, not a probability**) and decays
  over time. Dependency runs on **hysteresis**: it latches at `addiction ≥ 0.5` but only releases below
  `0.3`, so a player hovering at the line can't flicker in and out every tick. `tickWithdrawalAll()` (minute
  cadence) applies `withdrawal.mods` through the ledger once time-since-last-use exceeds
  `withdrawal.onset_seconds`; re-dosing reverses it. The debuff is **scaled by a severity arc** rather than
  snapping on flat — ramps from a floor of `0.25` to full over `ramp_seconds` (30 min), holds through
  `peak_seconds` (2 h), then tapers over `taper_seconds` (6 h) back to the floor, which it never drops below
  while still addicted. Per-drug overrides ride the `withdrawal` block. `player._withdrawalActive` is a
  **Map** of `drugId → applied-mod signature` so an unchanged severity doesn't churn the ledger through a
  reverse-and-reapply every minute. **Death clears it** — `clearActiveDrugState()` zeroes `addiction` and
  `is_addicted` alongside doses, because the habit lived in the body the vat just replaced, and a clone
  that woke up owing withdrawal to a bender it never went on would be paying twice for one death.
  `tolerance` is deliberately kept: shedding it would make dying a free way to reset dose costs.
- **The arc is now SAID, not only felt (`withdrawal.stages`)** — added 2026-08-25. The severity curve
  above runs for the better part of eight hours and the player used to be told about exactly one moment
  of it: `withdrawal.message`, fired once on first bite. An eight-hour shape read as a debuff that
  switched on. `withdrawal.stages` is an optional map of **five beats** — `onset · rising · peak ·
  easing · tail` — and a line fires when the beat changes. ⚠ **The beat is derived from the clock, not
  from severity**, via `withdrawalPhase()`: severity is a hill that climbs to 1 and comes back down the
  far side, so a band on the number alone cannot tell going-in from coming-out, and those are the two
  beats that feel least alike. ⚠ The emission sits **outside** the mod-signature check, because the
  signature churns every minute as severity drifts and a plateau can leave it unchanged for hours —
  tying the line to it would either repeat constantly or be swallowed. `message` is **not** superseded:
  it is the one-line summary the drug-knowledge card shows for `DRUG_FACTS.WITHDRAWAL`, which is a
  different question from what today feels like. A drug with no `stages` still fires `message` at onset
  exactly as before. `player._withdrawalPhase` mirrors `_withdrawalActive` at all four lifecycle points
  — init, re-dose, stop, death/clone — because **a relapse restarts the sequence rather than resuming
  it**.

  The house rule for writing one is in [reference/plain-writing.md](reference/plain-writing.md), and it
  is a correction: De Quincey is emphatic that withdrawal is **not low spirits and not a wanting** —
  "the mere animal spirits are uncommonly raised: the pulse is improved: the health is better. It is not
  there that the suffering lies." It is specific, bodily and undignified. `scripts/content/withdrawal-stages.mjs`
  enforces that with a banned-phrase check, since nearly every message it replaced was about mood or appetite.
- ⚠ **Thirteen drugs can still addict a player and then do nothing**, because the withdrawal tick is
  gated on `wd.mods` and they have no withdrawal block at all. All are at `addiction_chance ≤ 0.1` and
  mostly psychedelics, where near-zero dependency is the correct design — so this is a known, listed
  gap rather than an oversight. `scripts/content/withdrawal-stages.mjs` prints the current list on every
  run. `drug_ether` (0.15) and `drug_static` (0.18) were the two that mattered and now have blocks.
- **Polydrug load** (`flags.drug_class`) — drugs of the same class share one ceiling, because they
  depress (or drive) the same system. Every same-class drug contributes its `doses_in_system` as a
  **fraction of its own tolerance-scaled ceiling**, and you overdose when the total reaches 1. For a
  lone unclassed drug that reduces to exactly `doses >= threshold` — the old law — so **untagged content
  behaves precisely as before**. Worked example: 4 drinks (4/8) plus one bag of tar (1/2) is 1.0 and
  kills, where either alone is survivable. Two classes are tagged, and only two, because only these kill
  by additive load: **`depressant`** (alcohol, blacktar, grey, lull, slow, ether) and **`stimulant`**
  (redline, coldfire, buzz, overclock). Psychedelics/dissociatives are deliberately unclassed — dangerous
  in other ways, but they don't stop your breathing by stacking — as are coffee and cigarettes, which a
  new player consumes constantly without meaning to take a risk. Spliced compounds carry no class (their
  carrier row has none), so they don't stack. When the mix is what killed you — the dose alone was
  survivable — the death message says so, and a survivable mix warns you on the way in; a death you
  couldn't see coming is a bug, not difficulty.
- **`flags.drug_family` is a different field, on purpose** — the *pharmacological* family
  (`stimulant`, `depressant`, `opioid`, `cannabis`, `psychedelic`, `dissociative`, `deliriant`,
  `nootropic`), authored on every psychoactive including the legal ones. It is **purely descriptive
  and carries no overdose, tolerance or withdrawal semantics**, which is exactly why it exists: the
  NPC reaction system (`plugins/npc-drugs`) needs to know a ketamine hole from a mushroom trip from a
  screaming deliriant terror, and reusing `drug_class` for that would have handed every psychedelic
  the additive ceiling and cross-tolerance this section deliberately withholds from them. **Family
  describes; class kills.** A regress case fails the build if any drug picks up a `drug_class` outside
  the additive-load set.
- **Class membership cuts four ways** — beyond the shared overdose ceiling above, `flags.drug_class`
  also drives: **substitution** (any same-class drug taken recently holds part of the class's withdrawal
  off, decaying back to full bite as its own `duration_seconds` runs out, floored at `SUBSTITUTION_FLOOR`
  — a cousin is never the drug you want, but it is why an addict takes what's nearest); **cross-tolerance**
  (`CROSS_TOLERANCE` = half of the strongest same-class tolerance, feeding *both* the dulled high and the
  raised ceiling — so class membership protects as well as endangers, and is never written back into the
  taken drug's own row); and **depth** (withdrawal severity scales from `WD_DEPTH_FLOOR` to 1 across the
  addiction band, so a casual user at the latch and a 0.95 addict no longer suffer identically).
  `isWired(player)` reports an active stimulant — `cmdSleep` asks it rather than growing its own
  pharmacology, so you cannot lie down on a live upper.
- **Uppers vs. the fatigue clock** — a stimulant does not rest you, it **borrows**. While `isWired`,
  `tickDrugs` walks `last_slept_at` FORWARD at `STIM_FATIGUE_RELIEF` (12×) off elapsed real time and banks
  every millisecond of it on the in-memory `player._fatigueDebtMs`; the moment nothing is holding you up
  the whole bank is handed back at `STIM_FATIGUE_INTEREST` (1.25×) and the crash line prints. So speed is a
  real way to finish the night at a real price — before this an upper couldn't touch fatigue at all *and*
  `isWired` blocked the bed, making it strictly worse than water. It moves **`last_slept_at` itself** rather
  than masking the readout, so a wired player reads as less tired everywhere at once (stats, the Vitals
  rail, the sleep-deprivation bleed) with no second number to drift. Sleeping clears the debt — that's the
  honest way out of a bender. In memory only, deliberately: logging out sleeps you, which would clear it
  anyway.
- **`habits` (the read-out)** — the whole model above is server-side and was otherwise invisible: a
  player could only infer tolerance, dependency and the withdrawal arc from stats moving for no stated
  reason. `habits` (drugs plugin) lists every substance you have a history with — decayed tolerance,
  whether it has you, time since the last dose, where you are on the withdrawal arc, and how many doses
  are still in you against the **current** overdose ceiling (which shrinks as tolerance fades — the
  relapse warning the system owes you). It formats `getDrugStatus()` and **computes nothing itself**:
  every derived value comes from the same constants and curve functions the ticks use, so the read-out
  cannot drift from the laws when one is tuned.
- **Spliced-compound identity** — every compound rides the same carrier row (`drug_compound`), so
  `player_drug_state` is keyed on a **`stateKey`** (`opts.stateKey`, built by `compoundStateKey()` in
  `commands/inventory.js` from the splice's `custom_data.sources`), not the drug id. Without it, doses,
  tolerance and the mod ledger pooled across unrelated compounds — three doses of one could overdose you
  on the first dose of another, and dosing B cancelled A's buffs. The same key names the ledger sources
  (`drug:<stateKey>` / `withdrawal:<stateKey>`). Because a compound has no `drugs` row, its composed blob
  is stashed in **`player_drug_state.effects`** at use time; the withdrawal tick resolves
  `DRUG_CACHE[drug_id]?.effects || state.effects`, which is what stops a compound latching `is_addicted`
  forever with no debuff and no message.
- **Withdrawal drip** — `*_regen_per_sec` keys in `withdrawal.mods` are a per-second rate, not a ledger
  buff, and are applied by `applyWithdrawalDrip()` over the minute tick (`rate × severity × 60`), clamped
  to the stat's cap and floored at 0. Never route them through `applyMods` — the ledger has no such field.
- **Session boundaries** — `activeDrugs` and `pendingOnsets` are memory-only while doses/tolerance are
  persisted, so `clearActiveDrugBuffs(player)` reverses the ledger and drops both at logout **and** on
  session replacement (`player.sessionReplaced`, emitted in `server/index.js` because a reconnect never
  fires `player.logout`). It deliberately does **not** clear `doses_in_system` — that would make logging
  out a free way to shed overdose risk; only death (`clearActiveDrugState`) does that. Deferred callbacks
  that write a player must gate on `isLivePlayer(player)` (world.js), since a reconnect discards the old
  object and a stale timer would otherwise persist frozen stats over the new session.
  **Ledger invariant:** a cap can fall through *either* ledger path — reversing a buff or applying a debuff
  — and [statmods.js](../server/engine/statmods.js) clamps the current value under it both ways (floored at
  1, so the ledger can never kill). So a withdrawal that carries `hp_max: -25` costs **real HP**: your
  ceiling drops and your current hp follows it down. Recovery restores the ceiling but **not** the hp —
  the cost stays paid, and you regen back up from there.
- **Appetite suppression** — a drug flagged `flags.smokeable` (cigarettes) is driven by the **smoking
  plugin** ([plugins/smoking/index.js](../plugins/smoking/index.js)) off the `player.drugUsed` event. On a
  smoke the plugin sets `player.appetiteSuppressedUntil` (ms); the hunger-decay line in `resourceTick`
  ([gameLoop.js](../server/engine/gameLoop.js)) reads that field and simply skips decay while it's in the
  future — plugin owns the field, engine reacts (the posture pattern). The plugin also owns the hacking
  cough and the onlooker "cool-reaction"; the Cool buff / Stamina debuff are plain `phases.peak_mods`
  (`stat_cool` / `stamina_max`). See [plugins.md](plugins.md).
- **Being stoned** — a drug flagged `flags.cannabis` (joints) is driven by the **cannabis plugin**
  ([plugins/cannabis/index.js](../plugins/cannabis/index.js)) off `player.drugUsed`. It sets an
  in-memory `player._cannabisHighUntil` (ms) and owns the four things that aren't stat deltas:
  a **global audio echo** (client `audio_echo` → `AudioEngine.setEcho`, a master-bus delay send so
  all sound shimmers), the **munchies** (its own tick drains hunger + narrates cravings — the deliberate
  inverse of cigarette appetite-suppression, which is why a joint is **not** `flags.smokeable`), the
  **giggles**, and **red eyes** on examine (the `player.appearanceNotes` fireHook in
  [commands/world.js](../server/engine/commands/world.js), mirroring `player.appearanceMisNotes`). The
  mellow itself (relaxation, cotton-mouth, dulled reflexes) is plain content on the drug row; joints are
  non-addictive (`addiction_chance 0`, no withdrawal) with a non-lethal green-out overdose. See
  [plugins.md](plugins.md).
- **Hallucinations** (`hallucination` block) — handled by the **trip plugin**
  ([plugins/trip](../plugins/trip/index.js)) off the engine's `drug.used` hook. Three modes:
  - `mode: "overlay"` streams scripted timed events + trippy client FX while the body stays in the real
    zone (attackable).
  - `mode: "dreamzone"` teleports the mind into an isolated off-map zone (`flags.is_dreamzone`) and spawns
    an **attackable phantom body** in the real zone that mirrors the player's HP — damaging it damages the
    player, and killing it kills them.
  - `mode: "phantom"` — a **deliriant**, deliberately silent: NO screen FX, NO `[trip]` text, NO "you are
    hallucinating" cue. Per-player **fake people/animals** (authored in the drug's `hallucination.phantoms`
    array, else a default roster) walk into the player's REAL room, act via ambient-styled emotes, and
    render into the room look identically to real NPCs/hostiles. They answer to `look`/`examine`/`talk`/
    `attack` as if real — until an interaction (a whiffed punch → the phantom evaporates, a bystander
    stares) reveals there was nothing there. The illusion follows the player room-to-room. Backed by the
    engine's per-player phantom registry [server/engine/phantoms.js](../server/engine/phantoms.js) (the
    law: a room can hold entities only one viewer sees; `matchPhantom` always defers to any real entity),
    which describe.js reads for the render and the trip plugin's specialized-action intercepts read for
    interactions. Reference drug: [content/drugs/drug_wraithdust.json](../content/drugs/drug_wraithdust.json).

  See the trip plugin for overlay/dreamzone FX (`trip_start`/`trip_event`/`trip_fx`/`trip_end` client
  messages, the `[trip]` markup tag, `#trip-overlay` + `.tripping` CSS, and inline trip audio). Trips
  (and phantoms) are in-memory; a login rescue in `server/index.js` bounces anyone stranded in a dream
  zone by a restart back to their anchor.

### What a drug LOOKS like

The vocabulary is [client/shared/drug-fx.js](../client/shared/drug-fx.js), read by the renderer, the
server and the gates. **Three surfaces**, and they are not interchangeable — each does a thing the
other two physically cannot. In the 3D view a fourth takes over from all of them: one shader pass over the
finished frame, with the depth of every pixel ([altered-states.md](proposals/altered-states.md), part A). While
it draws, the body carries `dfx-gl` and the CSS and the particle field stand down.

| surface | where | what only it can do |
| --- | --- | --- |
| `field` | [weather-fx.js](../client/game/js/panels/weather-fx.js) over the room pane | additive particles and haze. 14 names: `static tunnel tracers bloom crawl swim fractal shimmer spiders glitter smear veins embers pulse` |
| `screen` | `dfx-*` body classes, [drug-screen-fx.js](../client/game/js/panels/drug-screen-fx.js) + styles.css | the only surface that can warp the **text and UI**: `breathe sway blur double melt narrow jitter halo desat oversat` |
| `window` | [flight-drugfx.js](../client/game/js/panels/flight-drugfx.js) | the only surface that can bend the 3-D world out of a windscreen. `psychedelic drunk dissociative opiate stimulant deliriant` |

**The look is DERIVED from `flags.drug_family`, and it is a three-act arc rather than one slide.**
`FX_BY_FAMILY` gives each family its own come-up, peak and comedown, so a psychedelic looks like a
psychedelic with nothing authored and its visuals move with the drug — the arc rides the phase
engine (`tickDrugs`), which is the only clock that knows those moments, so there is no second timer
to keep in step. `effects.fx` overrides per row and `fx.none` switches it off outright (a cigarette,
which `VISIBLE_BY_CLASS` already refuses to show a bystander). Intensity is
`authored × phase scale × potency`, so **tolerance dulls the view as well as the high**.

**A room's furniture changes too**, in the 3D view: pieces melt, grow fur, walk, or become something else, by
the family you're on (`panels/room-warp.js`). It's drawn for you alone and the server never hears of it. The
text trip's transforms (`drug_transforms`) are separate and say their own things.

Four rules worth knowing before you touch any of it:

- ⚠ **A `phantom` hallucination resolves to `null` and must.** The whole illusion is that there is
  no drug; a screen announcing you are high deletes it. One `if` in a shared law, asserted by both
  the regress suite and `drugfx:smoke`, so an author cannot re-open the hole with an `fx` block.
- ⚠ **One owner per element.** `#main` was already contested — `.tripping`, `.unhinged` and
  `.insane` each declared their own `transform` + `filter` on it, a CSS animation beats an inline
  style, and the last rule in the sheet wins outright, so any two live at once meant one silently
  did nothing. Symptoms resolve to **amplitudes** (`--dfx-sway`, `--dfx-blur`, …) and the stylesheet
  carries **one rule per element**, in which a symptom that is not live contributes a zero rather
  than a competing declaration. That is what makes drunk-and-tripping one animation. The old
  `body.tripping #main` / `#output` rules are gone; `#trip-overlay` is an element of its own and
  stays.
- ⚠ **The client holds a source until it is told otherwise**, because only the server knows when a
  phase ended — there is no timeout behind it. Every path that stops a drug clears: expiry,
  overdose, death and logout. A missed clear is a player tripping over a sober room for the session.
- ⚠ **Two claims on one surface flatten the arc.** `trip_start` sends **no `profile`** for a drug
  the phase engine drives, and the drunk meter sends **no `profile`** either (the client already
  claims the window off `level`). Sources otherwise **compose** — drunk while tripping is two
  sources and you get both; screen symptoms union, field and window take the strongest.

⚠ **NO STROBE, at any dose.** A hard light flicker is a photosensitive-seizure risk. Every track
modulates on a curve slow enough to read as breathing, and `pulse` carries a **baseline under the
beat** — a pure `sin³` drew literally zero paint between beats, which the smoke caught.

A dark shape at the edge of sight is invisible on a dark theme. `spiders` and `veins` both shipped a
draft in near-black over a near-black background and drew nothing; both now draw in the background's
opposite, off `bgIsLight()`.

A harness that doesn't clear between frames isn't showing you the game: `_test.runEffect` stacks 90
frames on one canvas unless `clearEachFrame` is passed, which turns a 0.07-alpha heat haze into solid
white columns. The live loop clears every frame.

⚠ **`drug_transforms.fx` / `fx_intensity` were authored and read by nothing.** The columns had
existed since the transforms shipped and no code path had ever looked at either — the weather
stopped behaving in PROSE while the field over the room pane went on rendering the real drizzle.
The **weather scope** reads it now (that is where all four authored values already sat, and a
particle field *is* weather), as its own FX source contributing only a field, so a warped sky
composes with the drug's arc rather than restyling the client. Validated against `ALL_FX`, not just
the symptoms: every authored value is a weather name, and ash falling in a windowless corridor is
the point.

`npm run drugfx:smoke` is the gate ([scripts/shapes/drugfx-smoke.mjs](../scripts/shapes/drugfx-smoke.mjs),
in `pretest:regress` and `shapes:smoke`): every screen symptom has a composer branch *and* a
stylesheet hook, every window profile has a renderer branch, and every drug resolves to names that
exist. `weatherfx:smoke` separately proves each field name puts paint down. **The failure being
hunted is silence** — an unknown name renders nothing at all and looks exactly like a deliberate
blank, which is how a dream template shipped with `fx: ''` and went unnoticed for months.

### Alcohol — two clocks, and which owns what

`drug_alcohol` was the **only row in the game with nothing authored in any column**: no `phases`, no
`peak_mods`, no phase messages, no `tolerance`, no `withdrawal`, and `addiction_chance: 0`, while 24
drugs had a full come-up/peak/comedown and 26 had a five-beat withdrawal. The substance every bar in
Coldwater serves had none of it. The pass that fixed it is
[scripts/content/alcohol-arc.mjs](../scripts/content/alcohol-arc.mjs) (re-runnable, `--check`), with the
withdrawal half in [withdrawal-stages.mjs](../scripts/content/withdrawal-stages.mjs) under that file's
prose law like the other 26.

The reason it could not simply be authored on top of what was there is that **alcohol has two clocks**:

- **the BAC meter** (`plugins/intoxication`) owns **how drunk you are** — it sums doses, decays, and
  drives slurring, staggering, blackouts and the band stat block. Right shape for drunkenness, wrong
  shape for an arc: it is a scalar with no memory of where on the curve it is.
- **the drug row** owns **the arc around it** — the minutes before the drink arrives, the warmth once it
  does, and the hour afterwards.

So `peak_mods` deliberately carries **no stat the bands already move** (cool, reflexes, brains, endurance
are all theirs), or one drink would debuff a drinker from two places. It carries the anxiolytic half only;
the hangover is `comedown_mods` (above), and it is the longest phase on the row.

⚠ **Absorption is the reason it is possible to drink too much, and it is bounded by the decay rate.**
A dose used to land whole and instantly, which made over-drinking something you could only do on purpose
— the meter always told you the truth before you ordered the next one. `flags.absorb_seconds` bleeds the
dose into the meter instead (absent or 0 lands it whole, so every other path is untouched). But the meter
sheds `DECAY_PER_TICK` the **whole time a dose is arriving**, so a dose arriving slower than that is eaten
on the way in and **the meter never moves**: you drink, and nothing happens, with no error anywhere. The
first draft authored the honest real-world figure of fifteen minutes and did exactly that — 22 points over
900s arrive at 0.0244/sec against 0.0375/sec of decay. It is 31 points over 240s now, which **peaks at the
same 22 the bands were drawn around**: the lag is what is new, not how drunk a drink gets you. Both the
content script and the intoxication regress hold that inequality, against the plugin's own constants.

⚠ **`duration_seconds` is not cosmetic.** `tickDrugDecayAll` only sheds doses once `active_until < now`,
so lengthening the window also stops the body clearing alcohol for that span — which is what makes
overdose reachable at all. 240 → 1800 without touching the ceiling would have made four rust whiskeys
inside half an hour lethal, so `overdose_threshold` moved with it (8 → 14). **Never move one without the
other.** Tolerance then raises that ceiling, and `lethal_gain_ratio: 0.15` (against a 0.4 default) is the
differential-tolerance law aimed at the substance it was written about: a drinker's felt tolerance climbs
a long way while the dose that stops their breathing barely moves, so the relapse law bites hardest here.

⚠ **Known limit, left alone deliberately.** The hangover is scaled by `potency`, which is *one dose's*
strength, so twelve drinks and one drink produce the same comedown. Making it cumulative means the phase
engine reading the BAC meter, which is a coupling worth more thought than a content pass should spend.

### The once-over (2026-09-11) — what every row has, and how to see it

[`scripts/content/drug-audit.mjs`](../scripts/content/drug-audit.mjs) scores all 39 rows out of four on
things the engine READS — **ARC** (a `phases` block), **BITE** (`peak_mods` with something in it),
**HABIT** (a `tolerance` block) and **COMEDOWN** (`comedown_mods`, for the drugs whose comedown is its own
event). A report, not a gate, on the `models:quality` precedent. It exists because the alcohol gap was
invisible: you had to open 39 files and hold them in your head to notice. It went **3.00/4 with 15 of 36
complete to 4.00/4 with all 36**, via `scripts/content/drug-arcs.mjs`.

⚠ **A missing `drug_class` is not a finding** — 25 rows carry none and that is the documented design
above. The audit must never report it as a gap.

**The biggest gap was not alcohol or coffee — it was the hallucinogens.** Nine rows had no `phases` block
at all, so a k-hole, a salvia break or a lungful of ether fired a rich timed trip, took some sanity, and
left **every stat exactly where it was**. You could be unplugged from your own body and still shoot
straight, drive and win a fight. They have arcs now. ⚠ None of them gets a `peak_message`: each already
announces arrival with `onset_message`, so their come-up is set to their own `onset_seconds` and the
existing line *is* the peak line. ⚠ DMT, Threshold and nitrous deliberately get **no** `comedown_mods` —
coming back clean is the whole character of all three.

**Four faults it turned up, each invisible in the file it lived in:**

- ⚠ **A mod key nothing reads.** `applyMods` does `player[key] = (player[key]||0) + n` for whatever it is
  handed, so a misspelt stat neither throws nor warns — it invents a field on the live player that no
  reader has heard of. `drug_toluene` carried **`stat_smarts`** in two blocks; the six real stats are
  brawn/reflexes/endurance/brains/cool/senses, and that debuff had never once landed.
- ⚠ **A negative drip is floored only at zero.** `tickDrugs` clamps a regen at `<stat>_max` going **up**,
  so `+3 hp/sec` just refills fast and stops, and four rows ship `+1 sanity/sec` harmlessly. Going **down**
  it has the whole bar to eat. `drug_overclock` shipped **`sanity_regen_per_sec: -1` against a 150s peak**
  — one dose emptied a full 100-point sanity bar in a hundred seconds — authored at the same magnitude as
  those harmless positive ones. **Judge the two directions on different scales**, or the safe values look
  like the unsafe one.
- ⚠ **A silent arc.** `drug_grey_ampoule` ran a full 60/600/240 arc with **no `peak_mods`**: three authored
  messages over fifteen minutes with nothing behind them, while its withdrawal took `stat_brawn` and
  `stamina_max` the drug had never given.
- ⚠ **Prose firing out of order.** `drug_blacktar` and `drug_coldfire` both had a come-up **shorter than
  their own `onset_seconds`**, so the peak line printed while the drug was still arriving and the arrival
  line landed after it.

All four are now regress cases in `plugins/drugs/regress.js`, asserted across the whole cache rather than
per drug — they are only visible when you hold every row side by side.

**Coffee** was the last 0/4: no arc, no tolerance, no dependency, no withdrawal, on the most-consumed drug
after alcohol and the one players take *deliberately*, because it is the sobering agent. ⚠ Its overdose
window had to be **loosened**, not tightened — `duration_seconds` gates dose clearance, so 180s/threshold 6
was already six cups inside three minutes, on the thing a player chains when trying to sober up. 900s /
threshold 10 is ten cups in fifteen minutes.

**Coffee keeps you awake now** — and how it does is the part worth reading, because the
two obvious ways are both wrong and this doc used to say so. `stimulantPotency` weights every
active drug by **`flags.wakefulness`**, a 0–1 figure authored on the drug row, and takes the
strongest. Coffee is **0.6**.

⚠ **It is NOT `drug_class`.** That is the ADDITIVE OVERDOSE POOL (`classBurden`): everything
sharing a class is weighed against everything else sharing it, so putting coffee in the
stimulant class to make it keep you awake would also make a pot of coffee and a Redline count
toward one ceiling. That is a different claim about the body entirely.

⚠ **Nor can it read `drug_family`.** Coffee, cigarettes, loose tobacco and amyls are all family
`stimulant` with **no class at all**, and there is no sub-family separating them — so a family
rule hands a cigarette the same night of wakefulness as speed. Regress asserts all three of
those did not come along for the ride.

The default is the behaviour that shipped before the flag existed — a real upper is 1, everything
else is 0 — so **the other 38 rows are untouched**, which is what made this safe to add at all.
It reaches the fatigue clock through the seam tolerance already uses, so a cup relieves fatigue at
`STIM_FATIGUE_RELIEF × 0.6` and banks the same debt, and it reaches `cmdSleep` through
**`wiredSleepRefusal`** rather than a bare boolean — the sentence is proportionate, because
*"your heart makes it clear that isn't happening"* is the wrong thing to say about a cup of coffee.

**And a coffee you MADE now counts.** Until this, only the bought tin applied `drug_coffee`;
anything brewed or vended applied nothing, so the espresso rig handed you a hot drink with no
caffeine in it. Caffeine is derived from what went in the cup exactly as alcohol is
(`plugins/drinks/caffeine.js`) and lands on the same `useDrug` path — see
[systems-drinks.md](systems-drinks.md).

### What you KNOW about a compound (`known_facts`)

A player learns a drug by **consequence, not by a counter**. `player_drug_state`
already tracked `times_used`, and gating on it would have been trivial — but
"you have taken this six times, here is its overdose ceiling" is a database
telling you a number. Learning that ceiling *because you went past it and your
body revolted* is the game teaching you something. So each fact has exactly one
way in, and it is the experience that fact describes:

| Fact | Bit | Earned by |
|---|---:|---|
| `FELT` | 1 | taking it and surviving |
| `EFFECTS` | 2 | riding a full **peak** (the come-up is scaled down; the comedown is it leaving) |
| `DURATION` | 4 | riding one out to its **natural end** — top up early and you never find out |
| `OVERDOSE` | 8 | actually going over the ceiling |
| `ADDICTION` | 16 | the moment dependency latches |
| `WITHDRAWAL` | 32 | withdrawal **biting** — mods applied, not merely a clock passing onset |

Stored as a bitmask on **`player_drug_state.known_facts`** — no new table, because
that table is already exactly per-player-per-drug. `learnDrugFact()` is a
fire-and-forget bitwise OR, so it is idempotent, race-safe, and never awaited on
the drug tick. Knowledge never decays: you do not un-learn what a bad night
taught you.

**The gate is server-side.** `getDrugStatus` returns `learned.*` as `null` for
anything unearned, so an unknown value never enters the payload at all — a number
the client is merely trusted not to render is readable in devtools, which is not
a secret. Asserted in `plugins/tablet/regress.js`.

The Substances tab is two questions in one screen: **On hand** (drugs in your
pockets, each marked `known` or `unidentified` — you can see you are carrying
something without being told what it does) and **Experience** (what has been
through you, and only the facts you have earned about it).

## Sanity — the slide into madness

`players.sanity` (0–100, `sanity_max` default 100). Nothing in the **sanity plugin**
([plugins/sanity/index.js](../plugins/sanity/index.js)) *drains* it — drugs (`instant.sanity`),
`restore_sanity` consumables, **sleep deprivation** (below) and sleep own the meter. The plugin owns only the **consequence**: a
gradual, deliberately scarier-than-a-drug-trip dread that escalates as sanity falls, driven by its
`tick.minute` hook walking the live `world.players` (no DB reads — reads `player.sanity` off the live
object). One continuous intensity curve (`(50 − sanity)/50`, clamped) over three bands on the **raw**
sanity value:

- **creep (25–49)** — unease, no hallucinations yet. A cold closing-in vignette (`#sanity-overlay`)
  that deepens as sanity drops, a low dread audio bed, and occasional **misperception whispers**
  (private `.msg-dread` lines: "Something moves at the edge of your vision…").
- **halluc (below 25)** — you **start seeing things**. Fake people and animals are conjured into the
  player's **real** room and read as ordinary presences. These reuse the engine's shared per-player
  **phantom registry** ([phantoms.js](../server/engine/phantoms.js)); the **trip** plugin's
  look/examine/talk/attack specialized actions answer them for free (`matchPhantom` is global — a
  whiffed swing evaporates one). Whispers turn specific and close.
- **insane (≤0)** — full breakdown. The plugin sets `player.insane`; the engine's **substrate gate**
  in [commands/index.js](../server/engine/commands/index.js) then collapses ~55% of deliberate
  commands into nonsense (mirrors the `blackedOutUntil` blackout gate). `sleep`/`rest` always pass —
  sleep is the only way to climb back out. The flag lifts with **hysteresis** at sanity 10, so 0→up
  doesn't flicker; the FX/phantoms fully tear down only once sanity climbs back to the clear band (≥50).

Client FX is its **own** channel (`sanity_fx` → a dark, desaturating overlay + `unhinged`/`insane`
body classes) so it composes with an active drug trip rather than fighting the psychedelic
`#trip-overlay`. All state is in-memory (mirrors trips); the plugin removes only the phantoms it
spawned (`sane_*`), never `clearPhantoms` (which would wipe a concurrent trip's phantoms), and resets
cleanly on death/logout.

## Buffs & heal-over-time

Applied by the `use`/`eat`/`drink` command from item tags ([inventory.js](../server/engine/commands/inventory.js)):

- **`restore_hp` / `restore_hunger` / `restore_thirst` / `restore_radiation` / `restore_sanity` /
  `grants_credits`:** immediate clamped deltas.
- **`heal_over_time` `{amount, duration_seconds}`:** queued on `player.healOverTime`; `resourceTick`
  applies `perTick` HP each minute until exhausted or HP is full.
- **`well_fed`:** sets `wellFedUntil = now + 10 min`; while active and below max HP, `resourceTick`
  adds +2 HP/min.
- **`hydrating`:** sets `hydratedUntil = now + 10 min`; doubles radiation decay (see **Radiation**).

`stats` shows active buffs (Asleep / Healing / Well-Fed / Hydrated).

## Sleep

[apartments.js](../server/engine/apartments.js) `cmdSleep` + `tickSleep` (run from `resourceTick`).

- **Eligibility** (`getSleepEligibility`): your own apartment → best rest (`SLEEP_RESTORE_HOME` =
  18% HP / 15% sanity / 50% stamina of *missing* per minute); a `sanctuary`-tagged zone or someone's
  unlocked apartment → shallower (`SLEEP_RESTORE_SAFE_ZONE` = 8% / 5% / 35%); a zone that merely
  `allowsSleep` (e.g. a holding cell) → the same shallow restore but **no** sanctuary protection;
  anywhere else / a locked apartment that isn't yours → can't sleep. The `is_safe_zone` column was
  dropped WITHOUT conversion, so sleeping in the open requires a deliberately-tagged `sanctuary`.
- **Per minute asleep:** restore a slice of missing HP/sanity/stamina (stamina fastest — a good
  sleep leaves you rested well before your wounds knit or your head clears), drain 1 hunger + 1 thirst.
- **Fully rested is a NOTICE, not a wake-up.** When HP, sanity and stamina are all full and fatigue is
  gone, the sleeper gets one green line saying so (and the `rested` buff is granted right there, the
  moment it's earned) — and keeps sleeping. Bedding down to skip a night must not be cut short by the
  body happening to finish topping up.
- **Auto-wake** on any of: hunger or thirst ≤ 5, the alarm, body temp ≤ 34 °C or ≥ 40 °C, or the
  backstop at 180 minutes slept (`SLEEP_MAX_MINUTES` — hunger/thirst almost always bite first).
- Any command other than `sleep`/`rest` wakes the player and is then executed (`commands/index.js`).

### Fatigue — the clock you're sleeping off

Lives in [condition.js](../server/engine/condition.js), **derived from `players.last_slept_at`** and never
stored as a meter: no per-tick write, it survives logout for free, and there is no second number to drift.

- **Measured in GAME hours, not real ones** (`fatigueSpanMs()` divides by `getTimeScale()`). Everything else
  the body does — hunger, thirst, tolerance, withdrawal — runs on the game clock; fatigue was the odd one
  out. At the standard 3× the whole scale is ~24 real hours.
- **The curve runs to TWELVE days, not one**, because it's written off what a person actually does: 48h up is
  nothing, 96h up is unpleasant and survivable, and it's the later nights that take you apart. (Originally a
  three-day curve; **stretched 4× on 2026-08-01** alongside hunger, thirst and the bodily loads, so upkeep is
  background pressure rather than a drumbeat.)
  `FATIGUE_FULL_HOURS = 288`; bands at `TIRED 50` (~144h), `EXHAUSTED 65` (~187h), `RUINED 85` (~245h). The stat
  penalties stay deliberately gentle (Brains first, then Reflexes, ≤2 points) — **the teeth are the sanity
  bleed**, not the stats.
- **Sleep deprivation bleeds sanity** past `FATIGUE_RUINED`, in `resourceTick`
  ([gameLoop.js](../server/engine/gameLoop.js)), ramped rather than flat: 1 sanity per 6 game-minutes at
  `RUINED`, per 3 above 93, per 1 above 99 — so the third night empties the meter in about half an hour of
  play and hands you straight to the sanity plugin's dread/hallucination bands. It reads `fatigueOf`, which
  a stimulant has already moved, so being wired genuinely holds the madness off and the crash genuinely
  brings it on. `sanity` rides the existing batched resource write rather than adding a round trip.
- **Logging off sleeps you.** Any disconnect sets `offline_sleeping`; login resets `last_slept_at`
  ([index.js](../server/index.js)) and mirrors it onto the live object. So fatigue only accrues within a
  continuous session — which is why the three-day curve is affordable.
- **Sleeping it off** is priced as an OUTCOME, `SLEEP_FULL_CLEAR_MINUTES = 5` real minutes for a full three
  nights, via `sleepRecoveryPerMinute()`. It replaced a fixed real-time ratio that silently cleared a full
  night in 1.6 minutes once the speed knob moved off 1×.

## Bodily pressure

**Off by default (`BODILY_NEEDS = false` in the plugin).** Nobody has to go: the 1m tick sends no urges, no involuntary farts and no accidents, the `fart` gamble is never lost, and `pee`/`poop` work any time as roleplay, sounding and timing as a comfortable middling load (70). Food poisoning still has its episodes. Everything below describes the simulation with the switch on. There is no player toggle yet.

Owned by the **bodily plugin** ([plugins/bodily/index.js](../plugins/bodily/index.js)) — its own 1m
tick, skipping sleeping players. The engine keeps only the substrate half in
[bodily.js](../server/engine/bodily.js): stains (`stainClothing`/`stainZone`) and the digestion loads
(`foodLoad`/`drinkLoad`/`applyThirst`) that eating/drinking/drugs feed.

Two hidden float columns on the `players` row — `digestive_load` (bowel) and `hydration_load` (bladder) — accumulate as the player eats and drinks:

- **Eating:** adds `restoreHunger × 0.5` digestive load (the `consumable` path **and** drugs that restore hunger).
- **Drinking:** adds `restoreThirst × 0.6` hydration load (the `consumable` path **and** drugs that restore thirst).
- **No natural decay.** Waste doesn't evaporate by waiting: load only rises with intake and falls when you relieve yourself (or overflow).

**Threshold messages** (80–110) fire occasionally — every 3 minutes — as private ambient descriptions of increasing urgency, randomly selected from flavour pools. From digestive 60 an **involuntary fart** rolls each minute (~2%/min at 60 ramping to ~20%/min by 110) as a zone-audible warning. At >110 an **involuntary release** occurs with a zone-visible ambient message (no source attribution) and a dump to 0.

`foodLoad(restoreHunger)` and `drinkLoad(restoreThirst)` are exported so the `use`/`eat`/`drink` path can apply load at the same time as it applies the hunger/thirst restore.

**Hygiene** rides the same plugin. MIS `wash` (at a sink, a one-liner) and the bodily **`shower`** verb (gated on a shower fixture — `object_type='shower'`/`flags.shower`) clear accumulated grime. `shower` is the luxurious superset: a **~15s timed ritual** of hot-water beats that, on completion, wipes `clothing_contamination`, bare-skin `soiled_state`, dried `ejaculate_state`, and `covered_in_blood`, plus a brief cosmetic `refreshed` badge (~180s). Leaving mid-shower aborts it with no clean. See the **bodily** row in [plugins.md](plugins.md).

## Body temperature & thermal comfort

`players.body_temp_c` (float, initialised to `37.0` on login in [index.js](../server/index.js)), drifted once per minute by **`driftBodyTemperature`** in [gameLoop.js](../server/engine/gameLoop.js) for **every** player, awake or asleep. Clamped to **25–45°C** and rounded to one decimal.

This is an **engine** system, and it reads four fields it does not own — they must all agree on their names:

| Field | Owner |
|---|---|
| `player.insulation`, `player.exposurePenalty` | `recomputeInsulation`, [inventory.js](../server/engine/commands/inventory.js) |
| `player.wetness` | the clothing-wetness plugin (below) |
| `player._submerged` | the swimming plugin ([systems-swimming.md](systems-swimming.md)) — reroutes ambient entirely |

> **Sleep is not a shelter.** The drift was extracted into `driftBodyTemperature` precisely so the sleeping body runs the *same* equation: `resourceTick` used to skip a sleeper before it reached this code, which made sleep a total, free immunity to temperature — the canonical way to die of cold (falling asleep in it) was the one guaranteed way not to, and any blizzard was survivable by lying down. There is deliberately **no sleep-specific rate**; two copies of the equation would drift apart, and a bed's protection is simply that it's usually indoors. `tickSleep` wakes the sleeper at **34°C** (or 40°C on the hot side) — a full four degrees clear of the `<30°C` lethal threshold — which is the same courtesy hunger and thirst already extend. The drift uses `bodyZoneOf(player)`, not `current_zone`, so a **dreamer** freezes in the room their body is lying in rather than in the dreamscape their mind is visiting.

> **A roof is not always a shelter either.** `isIndoorZone` returns **false** for any zone flagged `open_sky`, even one that is `is_interior`/`is_building` — a roof, deck or helipad takes raw outdoor temperature, wind chill and precipitation. That is deliberate ("standing on the pad in a storm is standing in the storm", [systems-weather-extreme.md](systems-weather-extreme.md#1-thermal-siege-nearly-free)), and it is the one case where a player who believes they are inside is not.

**Ambient the body drifts toward.** `feltAmbientC(player, zoneId, tempOffset)` in [environment.js](../server/engine/environment.js) — **the one answer to "how cold is it where this body is"**, and the only thing that should ever be asked. It folds in the two things that are properties of the *player* rather than of the room (windproofing and a climate-controlled vehicle cabin, both below) on top of `getZoneApparentTemperature(zoneId, tempOffset)` — the "feels like" temperature (diurnal + per-tile weather offset outdoors, or a stored interior temp indoors; wind chill + humidity folded in outdoors only). See the apparent-temperature detail in [systems-world.md](systems-world.md); the temperature tick does not re-derive the curves. A **submerged** swimmer (`player._submerged`, owned by the swimming plugin) drifts toward `waterTemperature(zone)` instead and counts as fully wet regardless of gear — see [systems-swimming.md](systems-swimming.md).

### Vehicle cabins

**A room is a place; a cabin is a player.** Aircraft cockpits and truck cabs hold **20°C whenever the engine is running**, reach it within a minute or two of the key turning, and bleed it back to the weather once it stops. Mechanically this is `registerCabinProvider` in [environment.js](../server/engine/environment.js) — a plugin that owns vehicles answers *which cabins exist right now, who is sitting in them, and is the engine turning*; the engine owns the thermometer, the setpoint and both rates (the constants are in [systems-world.md](systems-world.md#vehicle-cabins)). Providers today: [plugins/trucking/hvac.js](../plugins/trucking/hvac.js) and [plugins/flight/hvac.js](../plugins/flight/hvac.js).

> **Why this is not a `registerHeatSource`.** A heat source warms a *zone*, and a driver's `current_zone` is the road tile the rig is over — a public outdoor tile with pedestrians on it. Warming the zone would heat the street. And a pilot's `current_zone` is the airfield they took off from (takeoff removes occupants from the zone's player set but has nowhere to move them to), so before this every thermal question about a pilot was answered by the weather on a patch of ramp they were four thousand feet above, with full wind chill besides. A cabin is climate control that travels with a **person**, which is exactly the distinction the seam draws: the driver and the pedestrian stand on the same tile at different temperatures.

The cabin **replaces** the ambient rather than offsetting it — it is climate-controlled air, so it takes no wind chill and no zone `temp_offset`. A cabin with the engine off still blocks the wind, because you are sitting inside it. A cabin nobody is in is dropped from the map entirely, so the next person to climb in starts from the weather rather than inheriting a journey they never took.

> **The room always wins.** Anything with real interior zones is already covered by the ordinary indoor HVAC above and is deliberately excluded from the cabin path: the **Echelon**'s thirteen rooms run off her engine-room junction box (`gen_zone_echelon_engine_jbox`, `fuel_burn_rate: 0` — she is always powered unless the engine is disabled), and the **Leviathan**'s walkable cabin rooms are `is_interior` zones wired into `power_zones` off the airframe. Both were already held at 20°C and needed no change. Treating them as vehicle cabins as well would have let a parked Leviathan with cold engines drag its own furnished lounge below the identical room in a building, for no reason a player could see. The exclusion lives in the flight provider — see the ⚠ in its header.

**Setpoint parity is deliberate.** A cab is not a *better* room than a room; the moment it is, every interior in the game becomes the wrong place to shelter. What a cabin buys is **speed**, not a higher number.

> ⚠ **The HUD thermometer does not know about cabins yet**, and the obvious fix does not work. An occupied cabin sits in an *outdoor* zone, and `broadcastZoneWeather` pushes that zone an `environment.zoneTempTick` every 30s — the client reads the presence of its `cloudCover`/`precipRate` keys as "outdoor tick" and their absence as "indoor room". A per-player cabin push on the same wire fights the zone push twice a minute: the thermometer flicks between 20°C and the weather, and the rain overlay toggles with it. The body-temperature model is per *player*; that wire is per *zone*. Doing it properly needs a client-side "I am in a cabin" latch. Until then the number on screen is the air outside the cab — the **simulation** is correct, the readout is not.

**Windproofing.** Wind chill is a property of the *zone*; a shell is a property of the *player*. `windChillDelta(zoneId, offset)` isolates the wind's share of the feels-like figure (by running the apparent-temperature curve at the real wind and at zero, so the humidity terms cancel), and the drift gives back `chill × player.windproof`. `player.windproof` is coverage-weighted — **torso 0.65, legs 0.35** — from the `windproof` item tag, so a shell over both cancels the chill entirely. Without this the chill was applied to the ambient *before* any clothing and bit a bundled-up player exactly as hard as a naked one, which is the opposite of what a shell is for. **Windproof is not insulation:** a shell over nothing still leaves you in the cold, and the tag is separate from `waterproof` because oilskin sheds rain and flaps in a gale while a windbreaker does the reverse.

**Wet insulation — "cotton kills".** Soaked clothing stops being clothing. Only the `hydrophobic` share of your insulation (`player.insulationWet` — wool, neoprene, sealed shells, wicking synthetics) survives a soaking; the rest is interpolated away on `player.wetness`, losing up to **80 %** of its value. Wetness *also* still multiplies the drift rate, and both are intended: wet skin conducts faster even through neoprene, so wet wool beats wet cotton and never matches dry. Before this, wetness was a rate multiplier that **never touched insulation**, so a soaked arctic parka insulated exactly as well as a dry one — the largest single inaccuracy in the model. Applies to both sides, since wet clothing traps less heat in a heatwave too.

> **`hydrophobic` is load-bearing for swimming.** Submersion pins wetness to 100, so a wetsuit without the tag would lose 80 % of its rating the moment you got in the water — i.e. stop being a wetsuit. Tag any garment whose material genuinely works wet.

**Metabolic heat.** A body is a furnace, not a rock — and this was missing entirely, so standing still and running were thermally identical.

| Source | Worth | Side | Cost |
|---|---|---|---|
| Walking (moved in last 2 min) | +3 °C | **both** | — |
| Running | +6 °C | **both** | — |
| Shivering | +4 °C | cold only | 2 stamina/min |
| Sweating | up to −7 °C | hot only | 2 thirst/min |

**Exertion appears on both sides with the same sign,** because a working body makes the same watts whichever way the weather is trying to kill it. That's what makes the optimal play *opposite* at the two extremes: keep moving in the cold, sit still in the heat.

**The two defences are mirrors, and both fail.** Shivering stops below **32 °C**; sweating stops above **41 °C** (anhidrosis — hot, dry skin, the classic sign that heat exhaustion has become heat stroke). Either way the defence quits and the drift steps up at exactly the worst moment. Both transitions are messaged, because otherwise the player experiences the jump as the game misbehaving. Note the flavour pool has said *"You're not sweating anymore. That's very bad."* since long before anything made it true; it is earned now.

**Sweat is evaporative, not a flat bonus** — it delivers `SWEAT_COOLING_C × efficiency`, where efficiency is the product of:

- **humidity** — `1 − RH/100`. Saturated air takes no more water, so sweat runs off and cools nothing. This is the wet-bulb story, and why humid heat kills at temperatures dry heat doesn't.
- **wind** — up to +50 %, the one place moving air is your friend, and the exact mirror of wind chill.
- **hydration** — throttles below 40 thirst, zero when you can't pay the 2/min. Dehydration doesn't just make you thirsty; it removes the thing keeping you alive.
- **breathability** — `1 − 0.5 × windproof`. A sealed shell is boil-in-the-bag: the same garment that saves you in a gale traps every drop against your skin in a heatwave. One real property, honestly cutting both ways.

Sweating also feeds the hygiene substrate's `_sweat` meter, which listed heat as a source from the start and never received it. And it is now the **only** thirst drain in the heat — the old flat "hot bodies get thirsty" tick was removed rather than left to double-count.

**Clothing offsets.** Two effective temperatures are computed from the ambient:
- `warmthTemp = effectiveAmbient + insulation − exposurePenalty + metabolicWarmth` — used on the **cold** side.
- `heatTemp = effectiveAmbient + insulation` — used on the **hot** side.

`recomputeInsulation(player)` sums the `insulation` tag value of every equipped item into `player.insulation` and sets `player.exposurePenalty = (torso covered ? 0 : 10) + (legs covered ? 0 : 5)` from the equipped items' `slot` tags. The exposure penalty is subtracted **only on the cooling side**, so bare skin makes the cold bite (torso dominant, legs secondary) but is a relief in the heat. `recomputeInsulation` (alongside `recomputeArmor`) is re-run on every equip/unequip and on bulk-drop of equipped items, so the fields stay current.

**Drift.** With `COLD_THRESHOLD = 10` and `HOT_THRESHOLD = 35`:
- **Cooling** (`warmthTemp < 10`): body temp falls by `driftRate(10 − warmthTemp) × wetMult` per minute, `wetMult = 1 + wetness/100` (soaked ≈ 2× faster cooling).
- **Heating** (`heatTemp > 35`): body temp rises by `driftRate(heatTemp − 35) × wetMult`, `wetMult = max(0.70, 1 − wetness × 0.003)` (being wet mildly slows overheating via evaporative cooling).
- **Comfort band** (neither): metabolic thermoregulation relaxes the core toward 37°C exponentially at `REWARM_BASE × mult` per minute, snapping to 37.0 within 0.1°C.

**Warmth is a gradient, not a door.** That rate used to be a flat `0.05` with `warmthTemp` nowhere in it — so a 20°C room, a 35°C sauna and a freezing corridor-with-a-good-coat all rewarmed you at identical speed. Being *warmer* than merely comfortable did nothing at all, and that, not missing content, is why the game had no fires, heaters, blankets or hot drinks: **there was no mechanic that would have rewarded authoring one.** A brazier would have been a decoration.

Recovery now scales with how far past the cold threshold you actually are:

| warmthTemp | multiplier | rate | 30 → 36.9 °C |
|---|---|---|---|
| 10 (barely in band) | 1.0× | 0.050 | 83 min |
| 15 (outdoors, coat) | 1.4× | 0.071 | 58 min |
| 22 (indoors, dressed) | 2.0× | 0.102 | 40 min |
| 30 (heated + winter gear) | 2.7× | 0.133 | 30 min |
| 34+ (cap) | 3.0× | 0.150 | 27 min |

The floor is the old constant, so barely-in-the-band is exactly as slow as it ever was; everything above it is new headroom that clothing, shelter and heat sources buy. Capped at 3× so a heat source is a strong advantage and never an instant reset. Note the gradient is only reachable **inside the comfort band** — push `heatTemp` past 35 and you are in the heating branch instead.

**Heat sources.** `registerHeatSource(fn)` in [environment.js](../server/engine/environment.js) is a contributor seam like the smell/sound gather hooks: `fn(zoneId, baseTempC)` returns °C to add, summed into `getZoneTemperature` so the drift, frostbite's peripheral skin temperature and the HUD thermometer all read one number. **In-memory only by contract** — a heat source is runtime state (a burning fire, a battery with charge in it), never a persisted zone flag. Its first consumer is [plugins/warmth](../plugins/warmth/README.md): battery-backed space heaters that *hold a room at* a target temperature (a thermostat, not a bonfire — self-limiting, and two of them are not twice as warm) and run 12 in-game hours off their own cell once the grid drops.

**Carried warmth.** `player._warmC`/`_warmMin`, applied by [warmth.js](../server/engine/warmth.js) and burned down by the drift so there is exactly one clock. Fed by the `warming` item tag (hand warmers) and by hot drinks, which scale it by how hot the cup still is. Cold side only — a mug of cocoa is ~40 kcal against 70 kg of body, so it honestly models a *defence* against cold rather than calories added.

### The drift curve

`driftRate(d) = DRIFT_COEFF × d^1.25`, where `DRIFT_COEFF` is *solved* so the rate at a 10° deficit is exactly `0.1125 °C/min`.

| Deficit | °C/min | 37 → 30 |
|---|---|---|
| 5 | 0.047 | 148 min |
| 10 | 0.113 | 62 min |
| 20 | 0.268 | 26 min |
| 35 | 0.539 | 13 min |
| 50 | 0.841 | 8 min |

**The exponent was 1.75, and that tail was the least realistic number in the model:** a 50° deficit (arctic air on bare skin) cooled 37→30 in three and a half minutes against a couple of *hours* in reality, while ordinary cold — where players actually spend their time — was only ~4× fast. The error was concentrated almost entirely in the extremes.

It is **1.25** now, for a reason rather than a nerf. The steep curve was standing in for something real — a body's defences collapsing as it loses — but that collapse *is shivering*, and shivering is now an explicit term (+4 °C, costs stamina, switches off below 32 °C). Modelling it twice was the mistake. With the compensation explicit, what's left below the threshold is a body whose defence is already saturated, which is close to Newton's law: heat loss roughly linear in ΔT, with a little steepening for radiative loss and failing vasoconstriction.

**Pivoted, not merely flattened.** Anchoring the coefficient at a 10° deficit leaves ordinary cold untouched — it was closest to right and is the case players meet most — so only the tail stretches. Extreme conditions roughly double in survival time: long enough to be a journey to shelter rather than a coin flip, still lethal. The one trade is that *very* mild cold (a 5° deficit) got somewhat faster, 209 → 148 minutes, which is the unavoidable other side of pivoting and makes a chilly night marginally less toothless.

**Effects of core temperature** (on `body_temp_c` after drift):
- **Danger HP loss:** freezing (`<30°C`) or overheating (`>42°C`) increments `player._dangerousTempTicks`; after **5 continuous minutes** it deals **−10 HP/min** (hypothermia / heat stroke message), floored at 0 and feeding `handlePlayerDeath`. Any non-dangerous tick resets the counter, so short spells don't kill.
- **Thirst drain:** owned entirely by **sweating** (2/min while sweating, and nothing once anhidrosis sets in — which is correct, and quietly the most sinister readout in the game). The old flat `>40°C` drain was removed rather than left to double-count.
- **Stamina:** freezing/overheating drain −3/min, cold (`30–34°C`) or hot (`40–42°C`) drain −1/min; otherwise passive regen of `floor(2 × tempRegenMultiplier(tempC))` — full regen in 36–38°C (and mildly-hot 38–40°C), tapering to 0 at `<30°C` or `>42°C`.
- **Flavour:** `tempFlavorMessage(tempC, tick)` emits banded ambient lines (chilly → shivering → hypothermia; warm → sweating → heat stroke), rate-limited by tick count so they don't spam. Silent in the 36–38°C comfort band.

`body_temp_c` is persisted each tick and pushed to the client in the `resource_tick` `player_update` whenever it changes.

**Frostbite** is the peripheral half, and lives in its own plugin — see [plugins/frostbite](../plugins/frostbite/README.md). Core temperature asks whether the body as a whole is winning; frostbite is what happens to the parts it *sacrifices* to keep winning, which is why a superb coat used to make −30 °C free. It reads the windproofed apparent temperature with **no credit for core insulation** (a parka does nothing for your fingers) scaled by `player.extremityExposure` (hands/feet/head, owned by `recomputeInsulation`).

**Deep frostbite is the only permanent injury in the game.** Frostnip and frostbite are circulation damage and thaw on their own; past 90 the meter latches a floor and thaws only *to* it, because dead tissue does not warm up and come back. A `treat_frostbite` field kit walks it back but can never clear it — only the clinic's `CLINIC_TREAT` lifts the floor, billed per stage at a higher rate than a wound precisely because it's the one line on the bill the patient couldn't have waited out. It penalises the hand; it never costs you the hand (amputation is deliberately out of scope).

## Water temperature

`waterTemperature(zoneId)` — what a submerged body drifts toward. An authored `flags.water_temp_c` wins outright; otherwise it's derived from the **climate month**, damped: `clamp(4 + monthlyMean × 0.5, 2, 24)`, with underwater tiles 5 °C colder and capped at 12 °C.

Seasonal but *lagging* — a body of water has enormous thermal mass, so it tracks neither the time of day (no diurnal term) nor today's weather anomaly (which wanders ±11 °C), only the monthly mean. In practice: ~5 °C in January, ~15 °C in July. It was previously a flat **12 °C / 7 °C year-round**, which made a midsummer swim exactly as lethal as a January one.

> **Zone flags here come from `world.zones`, not `state.zones`.** The environment's own zone map is a snapshot of the **power graph** and contains only zones belonging to a power zone — which no body of water does. Reading flags from it meant `flags.underwater` was never seen on any of the **82** underwater tiles: every dive silently used the surface temperature, the deep-water branch had never once executed, and an authored `water_temp_c` was dead. Fixed 2026-07-29; the same trap applies to anything else reading world flags out of `state.zones`.

## Clothing wetness & drying

The [clothing-wetness plugin](../plugins/clothing-wetness/index.js). This is a **plugin**, not engine code: its `tick.minute` hook walks every live player, updates per-item wetness, and writes the aggregate to `player.wetness` — the field the engine's temperature tick reads as `wetMult`. Wetness is stored **per item** in `player_inventory.custom_data.wetness` (0–100 integer, merged via a `jsonb ||` update only when the rounded value changes); `player.wetness` is the **area-weighted** aggregate described below. Only items tagged **`gets_wet`** accumulate wetness.

**Water runs outside-in.** The tick builds one stack per body slot (`head/torso/hands/legs/feet`, from each garment's `slot` plus its `covers`), sorts it **outermost first** by the `layer` tag (`armor < outerwear < underwear`, defaulting to outerwear), and walks the water down it — `stackFlux`. Each garment absorbs the flux that reaches it and passes on `layerPassthrough`:

| garment | passes to the layer below |
|---|---|
| `waterproof` | **0.05** — an oilskin sheds all but a trickle |
| no `gets_wet` (plate, plastic) | **0.9** — holds no water, so it runs straight off onto what's below |
| cloth | **0.15 → 1.0**, linear in its own wetness |

That last row is the load-bearing one: **a dry coat protects the shirt under it and a soaked one doesn't.** Until 2026-08-10 every equipped garment wet at the same rate simultaneously and `waterproof` shielded against acid only — so a rain slicker over a shirt left the shirt exactly as soaked as no slicker at all, and the one garment a player would buy for rain did nothing about rain. A garment covering several slots absorbs the **area-weighted mean** of the flux arriving across them; a wettable with no body slot (an accessory, a slung bag) takes the full rate and shields nothing.

**`player.wetness` is how wet you FEEL.** Per slot that's `max(skin, the innermost garment's wetness)`, summed against `SLOT_AREA` — torso .36, legs .40, feet .10, head .09, hands .05 (sums to 1). It was previously an unweighted mean over *garments*, so a wet hat counted for as much as a wet coat and putting on more clothes changed the number without changing anything physical. A soaked shell over a dry shirt now correctly reads as dry.

**Sleepers are included** (rain doesn't check whether you're awake, and since the temperature drift now follows you into bed, exempting them would have re-created the immunity that change removed) — but they get no wetness *messages*; cold is what wakes them. Like the temperature tick, the hook reads `bodyZoneOf(player)`, so a dreamer's body gets rained on.

**Bare skin.** A player wearing nothing wettable is **not** simply dry. Skin takes whatever flux the stack lets through — **per slot**, so a hood keeps your head dry while your boots fill — and dries `SKIN_DRY_FACTOR` (8×) faster than cloth, soaked to bone-dry in ~7 minutes at the outdoor base rate. Skin *under* cloth only gets `COVERED_SKIN_DRY_FACTOR` (1.5×), which is the honest reason to take a wet coat off. Skin drying stays **linear** where cloth's is proportional: there's nothing absorbed to wick back out, just a film evaporating at a roughly constant rate. It's held in RAM (`player._skinWetness`), not an inventory row, because nobody logs back in still damp. This used to be a flat `player.wetness = 0`, which read as "bare skin dries at once" (true, and what the submersion branch hands over to) but silently also meant *bare skin never gets wet*: a naked player in freezing rain took the full −15 exposure penalty and **none** of the ×2 wet multiplier, making stripping off a way to shrug off a storm.

**Wetting** (outdoors, when `getZonePrecip` reports `precipRate > 0` and the zone is not `flags.is_interior`). Per minute:
- **Rain:** `rainWettingRate = precipRate^1.4 × 34`, × `drivenRainMultiplier = 1 + min(0.6, windKph/60)`. On the **outermost** layer: light rain (0.3) ≈ 20 min to soaked; moderate (0.5) ≈ 10 min; heavy (0.65) ≈ 7 min; torrential (0.95) ≈ 4 min. The old `precipRate² × 30` suppressed the bottom of the range so hard that light rain took 37 minutes — you're visibly wet in real light rain inside ten — so the exponent was softened to lift the light-to-heavy band while leaving torrential where it was.
- **Wind drives rain in** as well as drying it off, but deliberately weaker than `windMultiplier` dries (1.6× vs 2.5× at the cap), so a gale is worse than a still day while the rain falls and net-drying once it stops.
- **Snow** (`precipType === 'snow'`), piecewise: `≤0.2 → precipRate × 2`; `0.2–0.7 → precipRate × 6`; `>0.7 → min(precipRate × 3, 3)` (blizzard's dry wind caps the soak rate). **Not** wind-driven — blown dry snow is the one case where a gale wets you *less*, which the cap already encodes.
- **Absorption tapers** toward saturation (`absorbStep`, `SATURATION_TAPER = 0.35`) rather than running at full speed into the clamp.

Indoors, or when precipitation stops, items **dry** instead.

**Drying.** Evaporation is **proportional to the water still there** — `dryStep(prev) = prev − dryRate × (0.3 + 0.7 × prev/100)` — so a garment sheds the first half fast and keeps a long damp tail. It used to subtract `dryRate` flat, which dried the last 10 points as fast as the first 10, exactly backwards; the `0.3` floor is what keeps the tail terminating in finite time instead of crawling toward zero forever. `dryRate = baseDryRate × dryMultiplier(temp) × windMult × humidMult` per minute:
- `baseDryRate` = **3 indoors, 2 outdoors**.
- `dryMultiplier(tempC) = 1 + max(0, tempC − 15)/20` — every 10°C above 15°C adds ~50% (15°C→1×, 25°C→1.5×, 35°C→2×), using `getZoneTemperature`.
- `windMult = 1 + min(1.5, windKph/30)` and `humidMult = max(0.5, min(1.3, 1.5 − humidityPct/100))` (null humidity → 1×) apply **outdoors only**; interiors treat both as 1× (sheltered, HVAC-neutral).

**Thresholds & messaging.** `WETNESS_THRESHOLDS` at **25 / 50 / 75 / 100** ("starting to get damp" → "getting quite wet" → "very wet" → "completely soaked"), with matching falling messages as you dry ("almost dry" → "drying off" → "drying out"), plus a `"You're completely dry."` line when `player.wetness` reaches 0. Messages fire on the aggregate crossing a threshold in the appropriate direction; a `resource_tick` broadcast with `player_update.wetness` is sent whenever the rounded value changes.

**Feedback into body temperature.** `player.wetness` is consumed by the engine's temperature drift (above): wet clothing accelerates **cooling** (`wetMult = 1 + wetness/100`, up to 2× when soaked) and slightly retards **overheating** (`wetMult = max(0.70, 1 − wetness × 0.003)`). This is the sole cross-system coupling; the plugin owns the wetness value, the engine owns its thermal consequence, and they meet on the `player.wetness` field name. Sleeping players are skipped by the wetness hook.

## Status effects

[effects.js](../server/engine/effects.js) is a data-driven registry that ticks every second.
`registerStatusEffect({ name, label, onTick, acuity, stats, mob })` is the extensibility seam — the
engine ships `bleeding` / `burning` / `irradiated` / `corroding` / `choking` / `food_poisoning` /
`stunned` / `rested` / `sense_overload`, and plugins add their own (`refreshed`, `sick` in bodily;
`exhausted` in weightbench; `drowning` in swimming; `frostnip`/`frostbite`/`deep_frostbite` in
frostbite; `envenomed` in mutations; `psi_backlash`/`psi_seizure` in psionics). `applyEffect(player,
name, ticks, { source })` applies or refreshes one; the per-second tick persists and broadcasts
hp/stamina whenever an effect changes them.

Live callers: `resourceTick` applies `choking` to unmasked players outdoors during `ash` weather (see
[systems-weather-extreme.md](systems-weather-extreme.md) §4) — it drains stamina (−4/s), then HP
(−2/s) once winded — acid rain applies `corroding`, the cooking food-safety rules apply
`food_poisoning`, and `rollWeaponStatus` applies whatever a weapon's authored `status_chance` rolls,
on every landed hit in PvE and PvP alike.

**Effects also land on enemies**, but only the ones that opt in with a `mob` handler — today
`burning` and `bleeding`. A mob's effect ticks through `applyStrikeToEnemy` rather than writing HP
directly, so soak, injury and loot-on-death all still apply. The rules and the reasoning are in
[combat.md § Status effects](combat.md#status-effects). The first weapon to make use of it is the
PYRE-3 flame projector, which is ordinary content — a `weapon` with a `fire` damage type and a
`status_chance` of `burning` — plus the ammunition seam described there.

## Reading it back — the Vitals app

Every meter above is surfaced in one place: the Tablet OS **Vitals** app
([plugins/tablet/health-app.js](../plugins/tablet/health-app.js)), reached from the tablet home
screen or the `vitals` / `health` verbs (with an optional tab: `vitals apothecary`).

It owns **no** survival logic and must not grow any — it is a window onto sources that already exist
(the live player object, `conditionReport`, `statusLabels`, `getDrugStatus`, `hygieneOf`, the
sanity/intoxication plugins). Three tabs:

- **Vitals** — the meters (HP, sanity, stamina, hunger, thirst, radiation, core temp, fatigue, and
  intoxication once it's above zero), then *everything currently dragging on you*: active status
  effects, each stat penalty `conditionReport` is charging and why, live phased drugs with their
  phase and time remaining, withdrawal (biting, or a countdown to it), blood and hygiene. Above it, a
  quick-remedy strip that appears **only** for a meter that's actually deficient and **only** when
  you're carrying the answer.
- **Apothecary** — the medical/chemical subset of the inventory (anything joined to a `drugs` row, or
  tagged with one of the `restore_*` / `heal_over_time` / `laced_drug` keys), collapsed one row per
  item type, each with a derived effect line and a Use button.
- **Substances** — per-drug tolerance, dependency, time since last dose, and `doses_in_system`
  against that drug's tolerance-scaled overdose ceiling. This is the screen that makes the relapse
  law legible before it kills you rather than after.

The one mutating action routes through the engine's own `cmdUse`, so a dose taken from the tablet is
identical to one typed at the prompt — the `consume` plugin's timed drinking, route of
administration, tolerance, addiction and lethal overdose all behave exactly as they do at the prompt,
and the app never learns about the death path because `cmdUse` already owns it.
