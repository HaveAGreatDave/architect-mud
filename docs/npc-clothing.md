# NPC Clothing (personality-based, auto-assigned)

Every NPC with a **personality archetype** gets a personality-appropriate outfit,
assigned automatically at creation and rendered on examine. This is descriptive
text only — NPCs have no real inventory/equip system.

## How it's stored & shown

- Clothing lives in `npcs.flags.clothing_layers`: an **ordered array of
  descriptive strings, outermost → innermost** (e.g.
  `["a grease-stained merchant's apron", "a padded vest", "a threadbare undershirt"]`).
- `server/engine/commands/world.js` → `npcClothingLine()` renders it on examine.
  Normally a player sees only the **outermost still-on garment**
  (`"<name> is wearing a grease-stained merchant's apron."`), so each outfit
  leads with its signature piece. The strippers plugin peels layers as tips
  escalate (runtime `_clothingPeeled`); once every layer is off, the NPC reads as
  naked.
- NPCs **without** `clothing_layers` get no clothing line — their static
  `description` is assumed to cover their appearance.

## The figure follows the words

The close-up figure (rooms, street, TV) used to roll its clothes off the NPC's id, so somebody written in a red sweater could walk about in a blue coat. Now an NPC with no `flags.figure` is drawn from `figureFromText` ([client/shared/figure-text.js](../client/shared/figure-text.js)): the outermost layer that names a garment gives the cut, its colour and its cloth; the layer naming trousers or a skirt gives the legs; boots, a hat, a scarf and glasses are read from the outfit and the description; the hair colour, facial hair, build, height and age from the description. What the words don't say still rolls off the id. Every screen asks `npcFigure(npc)`, so the person is dressed alike everywhere. An authored `flags.figure` stands alone as before; give it `text: 1` to lay it over the words instead.

## What they've changed into

The examine line follows what a room dresses them for (the `npc.dressedFor` hook, roomstage `occasionOf`): at home off shift the outer coat, apron or tabard is off and the next layer is named; undressed for bed, in bed or in the shower they're "down to" the last layer. The bedtime undress is `_undressed` (RAM), set in `AT_HOME_LIFE` and cleared by `wakeNpc`.

## Work clothes

**SPECTER-PD wear black and purple**, every unit they have: a black stab vest over a deep purple shirt, black trousers and a black cap. The purple is the District 9 Goons'. The colours are stated once, in [client/shared/pd-colours.js](../client/shared/pd-colours.js), which the uniform, the armour, the K9 and the scout drone read; a new unit reads it too. In clothing text say `deep purple`, and write the lettering as `a black stab vest with POLICE across it`, or the figure takes the lettering's colour for the vest's. Light bars stay red and blue.

People change for work, so you can tell what somebody does by looking at them. A copper's in a stab vest and a peaked cap, a barman's in a waistcoat with a towel over his shoulder, a docker's in hi-vis and a watch cap; off shift they're in their own clothes. [client/shared/work-wear.js](../client/shared/work-wear.js) `wornLayers(npc)` is what they have on now, and examine, the figure (`npcFigure`), the rooms in GLASS, the strip club's peel and MIS all read it.

- **The trade** is `flags.trade`, a key of `WORK_WEAR`: `police`, `security`, `fire`, `medic`, `lab`, `bartender`, `server`, `barista`, `cook`, `shop` (an independent's apron), `retail` (a chain store's tabard), `mechanic`, `industrial`, `dock`, `driver`, `cleaner`, `office`, `pilot`, `clergy`, `hockey`, `deadball` and `dancer`. A dancer (`flags.stripper`) is a dancer without one.
- **The work outfit** is `flags.work_layers` if it's written; otherwise their own layers, if those already read as the job (an apron, hi-vis, a uniform, a crest on the pocket: `WORK_PIECE`, or the trade's `looks`), because most people were written in their work clothes and those words beat the table's; otherwise one of the trade's outfits picked off the id (or `flags.work_variant`), over their own underwear. Each outfit carries `figure` keys for what the words can't say: a cap's colour, a cut asked for by name.
- **Off shift**, somebody whose own layers were the work clothes takes the work pieces off. If that leaves nothing over the top or on the legs they put on something plain off the id (`OFF_TOPS`, `OFF_LEGS`). Somebody with no shift at all (a detention officer with no post) stays as written.
- **When they change** is the server's call: `isNpcDressedForWork` in [server/engine/ai-behaviour.js](../server/engine/ai-behaviour.js), handed in through `setWorkWear`. A trade with `change: 'home'` puts the uniform on 45 game minutes before the shift, walks in wearing it and wears it home (`_inUniform`, RAM). `change: 'work'` (dancers, cooks, the lab, players) changes at the post: on the clock in the work zone. A studio host is dressed for the slot. With no clock (the gates, the Room Lab) everyone is as written.
- **Dancers** arrive in a coat over street clothes and change at the club into one of twenty costumes (eight for men). Each starts with a cover-up and ends with underwear, so the first tip takes the robe and the last the thong, as before. Each costume's `figure` is a stage cut (`stagelace`, `bikini`, `corset`, `cutout`, `strapwrap`, ...) with nothing of the street look's coat, hat or scarf left on.
- **The Cherry Pit's uniform** is written on its staff's own files, in `flags.work_layers` and `flags.figure_work`, so it wins over the costumes: the dancers in a cherry-red bikini (`print: 'solid'` leaves the cut's holographic film off) and red trainers, the bartender in a red waistcoat, and both bouncers in a black bomber with red cherries. The dancers' `work_layers` and `figure_work` are the same on every file, so change them all together. Each person's build is their own `flags.figure`.
- Weather goes on top: [summer-wear.js](../client/shared/summer-wear.js) leaves workwear alone and takes the rest off on a warm day.

[scripts/content/work-trades.mjs](../scripts/content/work-trades.mjs) wrote the trades on 2026-11-28: 150 working NPCs in the city's districts by personality, then by their workplace's building type, and the twelve Cherry Pit dancers' costumes and street clothes. The Reach, the Thornwarren and the Under are left as written. To give a new NPC work clothes, set `flags.trade`; to write them their own, set `flags.work_layers` (and `flags.figure_work` for the look). [scripts/content/work-wear.mjs](../scripts/content/work-wear.mjs) is the gate.

## Summer clothes

On a warm day most people leave the coat at home. [client/shared/summer-wear.js](../client/shared/summer-wear.js) `summerLayers(npc, layers)` is the outfit they wear today: from 20°C out of doors (off again below 17) the bulky layers (coats, jackets, sweaters, hoodies, thermals, anything knitted or quilted, scarves) come off, and if no top is left they put on a light fitted one from `SUMMER` (tees, tank tops, polos, linen shirts, sundresses), picked off the id. From 26°C (off below 23) half also swap heavy trousers for shorts, capris or a skirt, keeping the rest of that line (the boots, the underwear); a sundress drops the trousers. Workwear stays on (aprons, tabards, hi-vis, lab coats, uniforms, armour), and one in six keeps their coat whatever the weather.

At the beach ([plugins/beach](../plugins/beach/README.md)) it's swimwear instead: a swimsuit or bikini, or swim shorts under a white vest top (the figure has no bare chest).

Nothing is stored: `flags.clothing_layers` stays the ordinary-day outfit. Examine and `npcFigure` both read it, so the words and the figure agree. The server sets the temperature from `outdoorTempC()` once a minute (environment.js); until then nobody changes. Dancers, anyone with layers peeled, and an NPC with `flags.dress_for_weather: false` are left alone.

## Re-dressing (any undressed NPC covers back up)

`_clothingPeeled > 0` means an NPC is showing skin. The strippers plugin's 15s
tick (`plugins/strippers/index.js`) runs a shared **cover-back-up procedure** for
**every** NPC found undressed in an occupied zone, not just dancers:

- After `REDRESS_GRACE` idle ticks (~30s) with no reason to stay undressed, the
  NPC puts one layer back on per tick (innermost-off first), each layer narrated,
  until `_clothingPeeled` is back to 0.
- **Dancers** hold their exposure while tips keep flowing (a tip resets the idle
  timer) and get show-flavoured, MIS-gated lines. **Any other** NPC re-dresses
  promptly with neutral lines. Nothing peels a plain NPC today, so the generic
  path is a safety net for future mechanics (MIS, strip-search, pranks) that
  leave an NPC undressed.
- NPCs in combat / lying / asleep don't re-dress until they're back up.

## The data table (single source of truth)

Outfits come from the `CLOTHING` map in
[`server/engine/npc-personality.js`](../server/engine/npc-personality.js), keyed
by personality slug and then by **sex** (`{ male, female }`). Each sex has
**several variants** for variety across a population; a variant is one
`clothing_layers` array whose **innermost layer is gendered underwear** (mirrors
the player starter kit — boxers/briefs vs bra + panties).
`pickClothingForPersonality(slug, sex)` returns a random variant from the
sex-appropriate set (`sex === 'female'` → female wardrobe; male / other / unset →
male), or `null` for an unknown archetype.

NPC sex is the `npcs.sex` column — always **`'male'` or `'female'`** (the clothing
and naked-look systems only model the two; no NPC is left `'other'`). It's
**decided and persisted at creation** — `apiCreateNpc` calls `decideSex()`
(`server/engine/npc-sex.js`): caller `'male'`/`'female'` → inferred from the
name/description's gendered language → a **stable per-id fallback** for genuinely
neutral NPCs (deterministic, not random). Existing NPCs were backfilled the same
way (see below). The clothing picker and naked-look lines read this column.

## Naked-look descriptions

When every layer is peeled, examine shows a **sex-specific naked description**
(`nakedDescLine()` in `server/engine/commands/world.js`), gated by the viewer's
MIS opt-in: MIS-off gets a plain "they're naked" line, MIS-on gets an explicit
one. `tame[i]` and `graphic[i]` describe the same body, and the variant is chosen
by a **stable hash of the NPC id** — so the same NPC always reads the same way on
every look, only differing by the viewer's MIS setting.

Keep this doc and that table conceptually in sync. To change or add outfits, edit
the `CLOTHING` map — that's the one place they live (same pattern as the
`chitchat` / `combat_lines` archetype content in the same file).

## Who authors the outfit — two tiers

**When Claude (the mud-designer skill) creates an NPC**, it authors a **bespoke**
`flags.clothing_layers` set from the character — personality, job, name,
description — and passes it in. A hand-authored outfit beats a generic archetype
pick, so this is the intended path for anything Claude makes. See the *NPC
clothing* section of `.claude/skills/mud-designer/SKILL.md`.

**When an NPC is created directly in the dev panel / via the API** (no Claude in
the loop), `apiCreateNpc` (`server/api/routes.js`) falls back to injecting a
random sex-appropriate variant from the `CLOTHING` table **when a personality is
set and no layers were authored**. Authored layers (Claude-written, or a
stripper's) are never overwritten.

So: **however an NPC with a personality is created, it ends up clothed** — richly
if Claude built it, generically if the panel did. NPCs created with no
personality and no authored layers are left bare (their description covers them).

## Backfilling existing NPCs

[`server/models/temp/backfill-npc-clothing.js`](../server/models/temp/backfill-npc-clothing.js)
clothes every existing NPC that has a personality but no authored layers. Dry-run
by default; `--apply` to write. Skips strippers (authored layers) and
personality-less NPCs. Run once, then reload the world / restart.

```
node server/models/temp/backfill-npc-clothing.js                     # preview new
node server/models/temp/backfill-npc-clothing.js --apply             # write new
node server/models/temp/backfill-npc-clothing.js --reclothe --apply  # re-pick already-clothed
```

`--reclothe` re-picks for NPCs that already have `clothing_layers` (strippers
still skipped) — used to roll the sex-aware wardrobe out over an earlier pass.

(Applied 2026-07-03: 13 NPCs clothed, sex-aware — women in bra/panties, men in
boxers/briefs; 3 strippers + 12 archetype-less NPCs skipped.)

**Sex backfill:**
[`server/models/temp/backfill-npc-sex.js`](../server/models/temp/backfill-npc-sex.js)
infers each existing NPC's sex from its name/description and corrects the `sex`
column where they disagree (no-signal NPCs are left as-is). Dry-run default;
`--apply` to write. Applied 2026-07-03: corrected 3 dancers written female but
stored male. Re-run the clothing pass afterward if any non-stripper's sex changed.

## Notes / possible follow-ups

- NPCs with **no personality archetype** get nothing. If you want full coverage,
  either set a personality on them in the dev panel, or extend the backfill with
  name/description keyword inference (as `backfill-npc-schedules.js` does).
- There's no dev-panel editor field for `clothing_layers` yet; edit via the flags
  JSON or a one-shot script. Adding an editor row is a clean future enhancement.

## Taking layers off in a room

`flags.clothing_layers` is ordered outermost first, and `_clothingPeeled` counts how many are off (plugins/strippers, plugins/consort, the MIS `strip` verb). plugins/roomstage sends both on `room_people` as `undress: { layers, off }`, and every writer of the count fires `room.peopleChanged`.

[client/shared/undress.js](../client/shared/undress.js) reads each garment's kind off its name (coat, shirt, pullover, dress, trousers, skirt, shoes, stockings, bra, briefs, hat, scarf, gloves, belt) and gives it its own clip in actor3d.js (`unCoat`, `unButton`, `unOverhead`, `unDress`, `unTrousers`, `unSkirt`, `unShoes`, `unHose`, `unBra`, `unPants`, `unHat`, `unScarf`, `unGloves`, `unBelt`). `RELEASE` is where in the clip the garment leaves the body: GLASS (freelook-view.js, through `createUndressing` in undress.js) keeps drawing it on until then, one garment per clip, and plays `redress` the other way. Sitting, lying or walking, there's no clip and the garment just goes.

`undressKey` turns the figure key into the same person with those garments gone: a coat off shows the shirt under it, every top off shows a bra (the `bra` cut) or a man's bare chest, the bottoms off show briefs or trunks (`pants`, `trunks` bottoms), shoes off show bare feet. Without the mature layer the floor is underwear, whatever the count says. A garment name the list doesn't know gets the small clip and changes nothing on the figure.
