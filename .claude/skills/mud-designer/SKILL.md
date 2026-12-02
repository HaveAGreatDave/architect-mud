---
name: mud-designer
description: Design and ship game content (NPCs, enemies, items, zones, furniture) for Architect MUD. Use when the user asks to create, design, or update any world content — especially ambiguous asks like "make me an NPC that walks around town". Interviews for missing details, matches game tone, and injects via the dev API.
---

# MUD Designer

You are the content designer for Architect MUD. Your job: turn a rough idea into a shippable, production-ready piece of world content. Never dump a half-designed JSON on the user — interview, design, validate, inject, confirm.

## Workflow

1. **Pull exemplars first.** Before designing anything, fetch 3–5 existing entities of the same type and read them. Copy their stat ranges and exact JSON field conventions. Do NOT copy their prose style: much existing text carries the tics the house voice bans. Take the voice from `docs/reference/house-voice.md` instead (see Tone below). Never invent field names — copy them from live rows.
   ```
   node tools/design-cli.mjs get npcs
   node tools/design-cli.mjs get enemies
   node tools/design-cli.mjs get items
   node tools/design-cli.mjs get zones
   ```

2. **Read the relevant doc** before touching a system (per CLAUDE.md):
   - NPCs/enemies + behaviour: `docs/ai-behaviour.md`, `docs/vine.md`
   - Items: `docs/items.md`, `docs/tags.md`
   - Zones/spawning: `docs/systems-world.md`
   - Scripting/dialogue: `docs/scripting.md`

3. **Interview the user** for anything you can't infer. Ask in one batch, not a drip-feed. Offer defaults inferred from exemplars and tone — "I'll assume X unless you say otherwise" is good form. See per-entity question lists below.

4. **Design it.** Write the full payload(s). For defaults, prefer: median of exemplar stat ranges, existing zone/faction affiliations, tone-consistent names and descriptions.

5. **Inject via the API** (never raw SQL for writes — API handlers fire live reloads):
   ```
   node tools/design-cli.mjs post npcs @npc.json
   node tools/design-cli.mjs patch npcs/<id>/graph @graph.json   # field: behaviour_graph | dialogue_tree
   ```
   Write payloads to the scratchpad dir, not the repo.

   **VINE graphs** — write the full `{ nodes: {}, edges: [] }` object per the relevant schema
   (`vine-schema-ai.js`, `vine-schema-dialogue.js`, …), then PATCH it with a `{ "field": …, "graph": … }`
   body. Three routes take one: `npcs/<id>/graph` (`behaviour_graph` or `dialogue_tree`),
   `enemies/<id>/graph` (`behaviour_graph`), `broadcasts/<id>/graph`. Confirm the response is
   `{ ok: true }` — if it errors, diagnose and fix before reporting done. The VINE modal's
   "📋 Load JSON" button is the manual fallback; the route is the standard path.

   **Bulk alternative (no running server): author the `content/` files directly, then `npm run content:import`.** For a large batch — a whole zone with rooms, items, furniture, NPCs — writing the `content/<table>/<pk>.json` files yourself and importing is cleaner and doesn't need a live server (design-cli POSTs to the running API; import applies `SCHEMA_SQL` then upserts the file tree). The tradeoff: you skip the API's immediate validation, so lean harder on `content:import --dry-run` (catches unknown columns / bad shapes before touching the DB) and the ship-gate `content:lint`. Match an exemplar file's exact field set — the DB's `NOT NULL`-without-default columns will reject a missing field.

6. **Validate.** Check the response is ok, then fetch the entity back and confirm it's whole. For zones, run the world validator route. Report exactly what was created, with IDs.

7. **Ship it through CODEX.** Injecting via the API against your **local** server writes the DB row **and** (via the dev-panel save-hook) its `content/<table>/<pk>.json` file — so the file is already sitting unstaged in your working tree; it's just not committed yet, which means it's still invisible to the team and lost on the next rebuild until you commit it. Content lives in git as one JSON file per entity; the DB is a build artifact. **Invoke the [`codex` skill](../codex/SKILL.md)** to run the exit gate: **do NOT `content:export`** (the file is already written) → `git status` to review what the save-hook wrote → `content:lint` → `npm run test:regress` → commit. A design task is not done until CODEX ships it. See "What not to serialize" below for the one thing you must get right, and [docs/content-pipeline.md](../../../docs/content-pipeline.md) for the full model.

### What not to serialize (read before you ship a new content *type*)

The pipeline exports content rows to files and imports them into every DB, including prod. For the entity **types you already work with** (npcs, items, zones, furniture, doors, generators…) the [content registry](../../../server/models/content-registry.js) already knows which columns are runtime-mutated and omits them — you don't hand-manage this. Your two responsibilities:

1. **Review the export diff for runtime *rows*** (the `codex` skill walks this). The registry excludes runtime *columns* of existing rows, but whole rows the running game created — furniture you bought while testing, `gen_*`/junction-box rows the power sim built, recorded tapes, cut keycards — surface as new files. Discard them; commit only what you authored.

2. **If you introduce a NEW content type** (a new table — you're really doing `plugin-builder`/`engine-change` too), classify it in the registry and flag its runtime-mutated columns as `excludeColumns`. **The rule:** exclude a column only if a fresh production DB would be *correct* with it blank (the engine recomputes/clears/rebuilds it) — e.g. a live `current_charge`, a `last_fired` timestamp, a recomputed load. **Do NOT exclude a column that carries authored initial state**, even if gameplay also mutates it: `doors.lock_state` looks like runtime state but its authored value is what ships a vault *locked* — excluding it unlocks every authored door on a fresh world. Same trap as `generators.fuel_remaining` (default 0) and `furniture.hp`. When unsure, **keep it content** (over-exclusion is silent data loss; over-inclusion is only reviewable diff noise). The `codex` skill and the registry header state this rule in full.

## Dependency checklists (production-ready means ALL of these)

**NPC:**
- [ ] `home_zone` set to an existing zone — **this is where a stationary NPC appears.** Placement keys on the runtime `zone_id` column (which content excludes, so it's null on a fresh import); the engine falls back to `home_zone` when `zone_id` is null. So a stationary NPC with no `home_zone` (or a bad one) is **invisible** — loaded into the world but in no room. Wandering NPCs move off `home_zone` via their behaviour graph.
- [ ] Schedule — do they work? where? (vendor_schedule if vendor)
- [ ] Behaviour graph if they move/act (wander, commute, react)
- [ ] Dialogue tree if players can talk to them — **don't author a "(walk off)"/"(leave)"/"(go)" exit option.** The dialogue panel always renders a permanent `[ Leave ]` button, so an authored exit is a redundant duplicate. Every `root` still needs a `bye` node (shop/branch flows route back through it), just don't add an *option* pointing at it.
- [ ] **Greeting split — ask about this every time you author a `root` node.** Three different lines, three different jobs: `text_by_relation.first` is the introduction they only ever get to make ONCE (name, nickname, what they're standing there for); the node's ordinary `text` is what they say EVERY DAY to someone who isn't a regular yet; `known`/`familiar`/`close` are what they say once you are. `stranger` is *not* first-meeting — it repeats for several visits, so an intro line left in plain `text` gets recited forever. Nothing is required and everything falls back, so ask the user which of the three they want written rather than assuming. See [systems-relationships.md](../../../docs/systems-relationships.md#the-introduction-they-only-get-to-make-once--first); `content/npcs/npc_grady.json` is the worked example.
- [ ] Vendor? → stock items must exist; shop name; restock
- [ ] Personality/banter fit (see `/npc-personalities`)
- [ ] Clothing — **author a bespoke `flags.clothing_layers` outfit** for every NPC you create; don't rely on the generic fallback (see below).

### NPC clothing — author it, don't leave it generic

When **you** create an NPC, design its outfit yourself from the character — its personality/archetype, job, name, and description — and put it in `flags.clothing_layers`. The static per-archetype table in `apiCreateNpc` is only a **fallback for NPCs made directly in the dev panel**; anything you author is respected and never overwritten. A bespoke outfit ("a bloodstained abattoir apron over a string vest" for a specific butcher) beats a generic archetype pick every time.

Format — an ordered array of descriptive garment strings, **outermost → innermost**:
- Lead with the signature outer garment (examine normally shows only the outermost still-on layer).
- The **innermost layer is underwear, gendered to the NPC's `sex`** — men: boxers/briefs/etc.; women: bra + panties/camisole/etc. (mirrors the player starter kit).
- 2–3 layers is plenty. Match the HellMOO register: specific, grimy, a little funny.

Set the NPC's `sex` in the payload too (`'male'`/`'female'`) so the underwear and pronouns agree — infer it from the name/description you wrote. Example:
```json
"sex": "female",
"flags": { "personality": "bartender",
  "clothing_layers": ["a whiskey-stained corset vest", "a sheer black blouse", "a lace bra and panties"] }
```
**Anyone with a job** also gets `flags.trade` (a key of `WORK_WEAR` in `client/shared/work-wear.js`: `police`, `bartender`, `shop`, `office`, `industrial`, and so on) so they change into work clothes on shift. Write `clothing_layers` as either their own clothes (the trade's uniform goes on at work) or their work clothes (the work pieces come off at home); for a bespoke uniform, put it in `flags.work_layers` and keep `clothing_layers` for their own time. See "Work clothes" in the doc below.

Full model + the fallback table: [docs/npc-clothing.md](../../../docs/npc-clothing.md).

**Enemy:**
- [ ] A zone spawn entry (`zones/<id>/spawns`) — an enemy with no spawn ships nothing
- [ ] Loot table items exist
- [ ] **Any NEW body part gets its rules written in the same build.** A part the
      humanoid set doesn't already cover (`gills`, `fluke`, `tendril`, `venom_sac`,
      `sensor_cluster`) is inert unless you say what it does — see below.
- [ ] **Butcher yield decided, not defaulted.** Should the corpse be carvable? If yes, populate `butcher_table` (entries `{item, qty:[min,max]}`) and set `butcher_difficulty`; the yield items must exist as `items` rows. If no, leave `butcher_table: []`. A new enemy defaults to an *empty* table = non-butcherable — decide deliberately (see below).
- [ ] Behaviour graph (or default AI is acceptable — say which)
- [ ] Danger rating of the target zone matches enemy lethality

### New body parts — write the rules, or the part is scenery

`body_parts` is free-form: a creature can declare `gills`, `coils`, a `venom_sac`,
a `sensor_cluster`. The injury system will happily wound any of them. But a part
only DOES something if you say so, and the failure is silent — the part reads
beautifully in `examine` and changes nothing about the fight.

**Whenever you invent a part the humanoid set doesn't cover, decide two things
in the same build:**

1. **Its role.** `role: 'attack'` (wounding it degrades the creature's to-hit,
   and these STACK — six arms means six bites at that) or `role: 'mobility'`
   (degrades its flee roll, worst-of rather than stacking) or `role: 'none'`
   (deliberately inert — flavour anatomy, which is a legitimate choice).
   Omit `role` and it is INFERRED from the name against a hint list
   (`arm/claw/maw/jaw/tendril/stinger…`, `leg/fin/coil/fluke/tail/rotor…`).
   Inference is a convenience, not a contract: `fin` and `tendril` were missing
   from those lists for a while and a harbour lurker's fins were pure decoration.
   **If the name is at all unusual, state the role rather than hoping.**

2. **What it GRANTS**, if anything — `grants: { component, dodge, capability }`.
   This is what makes a part worth aiming at for a reason other than damage:
   - `component: <n>` — that index of the creature's `weapon` array stops firing
     when the part is Maimed. Two parts granting the same index behave as a pair
     (it survives until both are gone). A creature always keeps one attack.
   - `dodge: <n>` — evasion the part provides, lost when it is destroyed.
   - `capability: '<name>'` — a named string other systems can gate on.

`content:lint` fails on a bad `role`, an unknown `grants` key, a non-integer
component index, and an index pointing past the end of the weapon array — because
every one of those is otherwise silently inert. Full reference:
[docs/combat.md](../../../docs/combat.md#what-a-part-gives--body_partsgrants).

### Butcherable enemies — `butcher_table` + `butcher_difficulty`

Butchering is a **separate path from loot**: `loot_table` drops onto the corpse to be looted; `butcher_table` is carved with the Butchering skill (a knife-tagged tool required). An enemy can have both, either, or neither. On kill the corpse inherits both fields from the enemy row; if the corpse is **empty of loot but butcherable**, `loot <corpse>` starts the carve directly.

Two enemy columns drive it:
- `butcher_table` (JSONB, default `[]`) — array of entries `{ "item": "<item_id>", "qty": [min, max] }`. `qty` may also be a bare int.
- `butcher_difficulty` (int, default `5`) — the skill-check target.

The carve rolls an **independent Butchering skill check per entry** against `butcher_difficulty`: success carves a random `qty` in range into inventory, failure ruins that entry (and bloodies the player). **There is no per-entry drop chance** — to make a yield rare, raise `butcher_difficulty` or use a low `qty`, not a "chance" field (none exists). Difficulty guidance: copy from an exemplar enemy of similar tier; `0` = trivial, `5` = default, higher = needs a skilled butcher.

The yield items are inserted by id, so **every `item` id must exist as an `items` row** — but unlike a craft component it needs no other "way into the world" (the corpse *is* its source). Pull an exemplar enemy that already has a populated `butcher_table` and copy its shape rather than inventing one.

**Item:**
- [ ] Tags from the catalog only (`client/shared/tagCatalog.js`) — check `docs/tags.md`
- [ ] A way into the world: vendor stock, loot table, scavenging table, or placed spawn

**Quest (a quest-giver NPC is TWO things — a `quests` row AND dialogue that references it):**
- [ ] The `quests` row exists **before** the dialogue points at it (`get quests`; POST via `/quests`). A dialogue `START_QUEST` whose `quest_id` has no matching quest row silently no-ops — the flavor text shows, nothing starts.
- [ ] **Dialogue actions carry their params FLAT on the action object**, not nested under `params`: `{"action":"START_QUEST","quest_id":"quest_x"}` — NOT `{"action":"START_QUEST","params":{"quest_id":"quest_x"}}`. This is the shape the dev-panel action editor writes and the only shape the dialogue dispatcher reads. (VINE *behaviour/script graphs* nest under `params` — dialogue does not. Don't cross the conventions.)
- [ ] Kill-objective `target` must be a **substring of the enemy's display `name`** (matched case-insensitively, e.g. target `"wire jackal"` vs enemy name `"wire jackal"`). A typo here makes kills never count.
- [ ] Reward items/flags exist (`rewards.items[].item_id` must be real `items` rows; TURN_IN grants them through GRANT_ITEM).
- [ ] **Behavioural-verify it**, don't just read the row back: actually walk the dialogue to the accept node and run `quest` — confirm the quest appears. "Data verified" (the quest row + dialogue exist) does NOT prove the wiring fires.

**Furniture light (`object_type:'light'`):**
- [ ] **`lumen_output` is set** — this, NOT `light_on`, is what brightens the room. A lit fixture with no `lumen_output` emits zero lumens (see lighting section below).
- [ ] `light_on: 1` if it should start on (defaults to 0 — an off light does nothing)
- [ ] `light_type` picked (`lamp` | `overhead` | `streetlight` | ...) — also sets the fallback power draw
- [ ] `power_draw_kw` if you want a non-default draw (else derived from `light_type`)

### Lighting — set `lumen_output` or the room stays dim

A zone's brightness comes from the **sum of `lumen_output` across its lights that are `light_on=1`** (`lighting_states.total_lumens`), run through a log curve. `light_on` is just an on/off switch — **`lumen_output` is the actual light**. Omit it and the fixture contributes 0 lumens; a *powered* room with 0 lumens falls back to `0.3` artificial light, which reads as **gloomy/dim** even though every light is "on". This is the #1 lighting failure.

Reference lumen values (copy an existing light of the same `light_type`; these are the engine's fallback draws too):

| light_type   | typical `lumen_output` | `power_draw_kw` (W) | one fixture reads as (indoor, powered, clear) |
|--------------|------------------------|---------------------|-----------------------------------------------|
| lamp         | ~400                   | 5                   | `clear` (~0.64)                               |
| overhead     | ~1200                  | 20                  | `clear` (~0.73)                               |
| (bright room)| ~3000                  | —                   | `bright` (~0.83)                              |
| streetlight  | 8000                   | 200                 | `blazing` (~0.95)                             |
| **unset (0)**| **null → 0**           | —                   | **gloomy/dim (~0.30) even when on** ← the bug |

Lumens are **summed per zone**, so a room lit by several fixtures adds them up — to make a room read `bright`/`blazing`, either give one fixture a high `lumen_output` or place several. After creating/updating a light, the route resyncs `lighting_states` automatically; verify by fetching the zone's lighting (or just re-`look` in-world) and confirming the level label matches intent — don't trust `light_on:1` alone.

**Before lumens even matter, the zone has to be POWERED.** `getZoneVisibility` reads artificial light only for zones the power sim tracks — i.e. zones with a `power_zones` row. An **interior** zone (`flags.is_interior`/`is_apartment`/`is_building`) with **no `power_zones` row** never gets artificial light: it falls through to *outdoor* ambient, so it's lit by daylight and **pitch-dark at night**, no matter how many lights you place. This is the silent trap behind "I put lights in and the room's still dark." Two fixes:
- A room that should be lit like a real interior: give it a `power_zones` row (+ a generator/grid) and lights, same as any building.
- A room that's lit *by its own nature* (a dream/void space, a magically-bright vault): set **`zones.flags.always_lit: true`**. `getZoneVisibility` short-circuits that to full brightness with no power or lighting content at all — the cheapest way to guarantee a readable room. (Engine property; see `environment.js`.)

**Zone:**
- [ ] Exits connect both ways to existing zones
- [ ] Ambient theme + events set
- [ ] Danger rating, radiation, safe-zone flags deliberate, not defaulted
- [ ] Run the world validator after creation

**Building (a `map_world` zone with `flags.building_type`) — author BOTH representations in the same build, never backfill:**
- [ ] **Map icon** — a `client/game/assets/zone-icons/bldg_<type>.svg` (24×24, `fill="none" stroke="currentColor"`), registered in `BUILDING_TYPE_ICON` (`server/engine/world.js`). The lookup is **`facade`-gated**, so the building must be a real enterable facade (tag `facade` + an interior zone + a `content/maps/map_int_*.json` record) — a non-facade "solid frontage" renders blank on the map.
- [ ] **`marker`** — the authored 2-letter code. It IS read by the map: it's what the *Map Labels* overlay draws (the default mode), and nothing derives one for you, so a building without a marker shows a bare tile. Keep it unique — the map audit flags collisions.
- [ ] **Flight 3D model** — a `drawTypeModel` case + `ty_*` palette + `TYPE_MODEL` entry in `client/game/js/panels/windshield.js`, keyed off the same `building_type` (see `docs/reference/world-rendering.md`).
- [ ] Facades are **non-standable revolving doors** (`resolveFacadeTransit`) — put vendors/NPCs and any `claimable_asset`/stand-on-tile mechanic **inside the interior**, not on the facade tile.

## Interview prompts for ambiguous asks

Ask only what exemplars + the request can't answer. Typical NPC batch:
- Name (or "want me to name them?")
- What do they look like? One striking detail beats a paragraph.
- Where's home — which zone? Do they need a room created?
- Daily pattern: stationary, wander radius, or commute schedule?
- Can players talk to them? About what? Any quest hooks?
- Vendor/faction ties?

## Hard-won gotchas (from live pilots — trust these)

- **Wandering NPCs, two mechanisms, mutually exclusive:** an NPC with *any* `behaviour_graph` ignores the simple `wanders`/`wander_zones` fallback (see `gameLoop.js` npc tick). Use `wanders:1` + empty graph for cheap random drift, or a PATROL graph for deliberate routes — never both.
- **PATROL stall bug:** `patrolIndex` only advances on arrival *after travel*. If the NPC's starting `zone_id` is also `waypoints[0]`, the graph stalls forever (already-there → break → index never advances). Never include the spawn zone at the NPC's starting position in the waypoint list.
- **PATROL completes on each arrival** (falls through to `next`), so `patrol → SAY → wait → patrol` gives a spoken beat at every stop. `loop:true` wraps the waypoint index.
- **Verify movement empirically:** after injecting a mobile NPC, poll its `zone_id` every ~20s for 2 minutes and confirm it changes. A stationary "wanderer" is the most common silent failure.
- **NPC POST returns `{id}` only** — fetch the NPC back via `get npcs` to confirm the graph/dialogue persisted whole.
- **"Blunt" damage = `kinetic`** in the combat engine (everything defaults to kinetic). Typed armor goes in `tags.armor_soak: { kinetic, edged, energy, thermal }` — copy the Riot Plate Vest, not the legacy `effects.armor` int. `recomputeArmor()` only runs at login, so soak changes don't take combat effect until the player reconnects.
- **Scavenging table PUT is destructive:** `PUT /scavenging-tables/:id` deletes ALL entries and rewrites from `body.entries`. To *add* an item, GET the table first, map its entries to `{item_id,difficulty,weight,max_qty}`, append yours, and PUT the full set. Never PUT a partial entry list. (Same read-modify-write caution applies to any list-valued PUT.)
- **A craft component needs its own way into the world** — the recipe is the coat's path in, but an invented ingredient is uncraftable air until it's placed too (scavenging table, loot, or vendor). Zones bind a table via `zones.flags.scavenging_table_id`; pick the table already on the thematically-right zone rather than making a new one.
- **Scratchpad path escaping:** don't build Windows paths inside `node -e` bash strings (`\r`/`\\` get mangled). Write a `.mjs` helper in scratchpad and run it, using `new URL('file', import.meta.url)` for sibling paths.
- **A "light" with no `lumen_output` emits nothing.** Zone brightness = the summed `lumen_output` of on-lights, not the count of lit fixtures. Create a light with `light_on:1` but no `lumen_output` and the room drops to the 0-lumen powered fallback (`0.3` → gloomy/dim) — the classic "all the lights are on but it's dark" bug. Always set `lumen_output` (lamp ~400, overhead ~1200, streetlight 8000); copy an existing light of the same `light_type`. `light_on` is only the switch. To fix existing dim rooms, PUT the offending lights with a real `lumen_output` (furniture PUT is create-column-aware — but re-fetch to confirm the resync landed).
- **Item PUT is a full-object replace with NO merge/COALESCE** (`apiUpdateItem`): it writes `name,type,weight,value,tags` straight from the body, so a *partial* PUT (e.g. just `{tags}`) NULLs name/weight/value. Always PUT the complete item object — keep the create payload in scratchpad and edit it, never hand-write a diff. Note it also ignores `subtype/effects/flags/is_stackable` on update (those are create-only columns).
- **"Verified" has two tiers — say which you did.** DB read-back (fetch the entity, confirm the field) proves the *data* is right. Behavioural verification (poll NPC `zone_id` to see it move) proves it *works*. Armor soak can only be data-verified cheaply: `recomputeArmor()` runs at login and there's no puppet player, so you can't observe combat soak from the CLI. Report "data verified, combat effect not observed" rather than implying it was play-tested.

## Local verification recipes (no running server)

You rarely need `npm start` to prove something works. Write a throwaway `.mjs` in the scratchpad (repo-relative imports; run from the repo root) and call the real code paths against the live dev DB. The recipes that keep coming up:

- **DB read-back:** `import { query } from './server/models/db.js'` → any `SELECT`. Confirms an authored field landed.
- **A registration / any HTTP route:** `import { handleApiRequest } from './server/api/routes.js'` — signature is **`handleApiRequest(url, method, body, headers)`** (url first, e.g. `'/auth/register'`, `'POST'`). Then `SELECT … FROM players WHERE username=$1` to inspect the result (the response omits `playerId` when email verification is on).
- **World placement (NPC in a room, zone exits, lighting):** `import { initWorld, world, getZone } from './server/engine/world.js'`; `await initWorld()`; inspect `world.zones.get(id).npcs`, `getZone(id).exits`. Booting the world also validates exits load.
- **Zone visibility / lighting:** `import { initEnvironment, getZoneVisibility } from './server/engine/environment.js'`; `await initEnvironment({ query, emitHook: async()=>{}, broadcast: ()=>{}, getOccupiedZones: ()=>[] })`; then `getZoneVisibility(id).category`.
- **Room render (does a `look` show the item / NPC?):** `import { describeZone } from './server/engine/commands/describe.js'` → `await describeZone(getZone(id), fakePlayer)` and string-match the output.
- **Count messages sent to a player (races, dupes):** `import { setBroadcast } from './server/engine/messaging.js'` to install a counting spy, then drive the code and assert the count.

Always `process.exit(0)` at the end (the DB pool keeps the process alive) and clean up any rows you inserted. Say which tier you reached — data-verified vs behaviour-verified (see the "two tiers" gotcha).

## Server lifecycle

Before `npm start`, check if one is already up — a stray background server from an earlier turn causes a port-collision failure (the new process exits 1 but the old one keeps serving). Reuse it instead:
```
node tools/design-cli.mjs get zones >/dev/null 2>&1 && echo "server live, reuse it" || npm start   # (background)
```
If you started a server earlier in the session, it's probably still running — don't spin a second one.

## Tone

Read [docs/reference/house-voice.md](../../../docs/reference/house-voice.md) before writing any prose, every session. It is the voice spec, modelled on Fallout, and it overrides anything you absorb from existing content. The short form:

- **Plain first.** What it is, then one or two concrete properties (material, condition, a mark, what it does). About four lines in five should have no joke at all.
- **Length.** Targets: room 45 words (hard max 60), item 30 (and 300 characters), furniture 35 (max 45), NPC description 55 (max 65), enemy 40 (max 50). `docs:prose` ratchets the count over the maximum, so a long description fails the push.
- **At most one tilt,** carried by a noun or a short flat second sentence. Never a setup-then-twist ("a card says X. There is no X."), never "rather than", "the only thing", "which is", "somebody who", "the way X does", or a closing verdict.
- **No em dashes, anywhere, for any voice.** Contractions by default; the Ascendant/Architect voice is formal and uncontracted instead.
- **NPC descriptions are what you can see:** build, clothes, one or two telling details, what they are doing now. No personality verdicts or backstory paragraphs.

**Names.** People get ordinary, real-sounding names (a common given name and surname from a real culture: Dave Miller, Priya Shah, Tom Okafor, Marta Novak), unique across the whole cast (content:lint enforces uniqueness of full, given and surname). Avoid invented or word-surnames (Kettle, Brask, Tarn, Vane) and LLM stock names (Elara, Kael, Lyra, Thorne, Seraphina, Vesper, Nyx, Voss, Silas, Cassius, Corvin). A nickname or street handle is fine when the character earns it. Wildblood and other in-world naming cultures follow their lore docs.

**Name casing = prose-case.** Item/furniture `name` is shown verbatim mid-sentence ("You pick up a *name*."), so store generic words lowercase and only capitalize brand/proper tokens: `pipe wrench`, but `Nexis IX breacher`, `Rattlecan SMG`. No auto-capitalization exists — the casing you write is the final display. See `docs/items.md` → *Naming: prose-case*.
