# Findings: the six-month review (2026-12-20)

**Status: the quick fixes are done (PR #84, merged 2026-12-21); the rest are open.** This is a point-in-time report. Counts are as of `origin/main` at `eb92b9d46` (2026-12-20), and each claim gives the command or file it came from, so it can be run again.

The first commit was 2026-06-19, so this covers six months to the day. Four read-only sweeps looked at where the effort went against [goals.md](../goals.md), the code, the game itself and the docs and process. The main claims were checked again by hand before this was written.

## The short version

- **The platform and the world simulation are healthy.** The content pipeline, the gates, the simulation and the free-tier discipline all hold.
- **The game goals.md describes has fallen behind.** Effort went to 3D from 8 September on, and priority #1 (the orders) got 1.6% of code churn over the six months.
- **There's little gear to lose and no sign of players.** About 9 weapons and 12 armour items exist, and the server sees about 0.2–0.3 world loads a day.
- **Process is the main risk.** Deploys were red for 13 days and nobody was paged. Work lands in "working tree" dumps, and the guiding docs are out of date.

## The numbers

| | |
|---|---|
| Commits | 3,759 on `main`, on 180 of 180 days |
| Authors | HaveAGreatDave 2,776, akerson 517, Claude 316, the usage-watch bot 100, Dave 50 |
| Code | about 1.05M lines of JS: client 531k, plugins 259k, scripts 145k, server 67k, tools 39k |
| Plugins | 173 (only 5 without a `regress.js`: bulletin, container, debug, emergency, lighting) |
| Content | 48,420 files, of which zones 18,011 and power_zones 18,001 |
| Docs | 294 `.md` files and 1.45M words in `docs/`, plus 147k words of plugin READMEs |
| Regress | 13,899 checks, all passing at `7c16afe7c` against a database built from `content/` |

**Commits per month**, bot commits left out: Jun 1,014, Jul 1,006, Aug 442, Sep 380, Oct 494, Nov 274, Dec 49. Commits got fewer and bigger, not slower. The mean commit grew from about 200 lines in June to about 5,800 in December.

## Where the effort went

Every touched file was put into one bucket by its path, and churn is insertions plus deletions from `git log --numstat`. Raw churn over-counts world content, because seven of the ten largest commits are scripted `content/zones` rewrites, so the code-only column is the fairer measure.

| Bucket, % of churn | Jun | Jul | Aug | Sep | Oct | Nov | Dec | All | Code only |
|---|---|---|---|---|---|---|---|---|---|
| The orders | 0.2 | 0.8 | 4.2 | 1.8 | 2.3 | 0.2 | 0.1 | 1.8 | **1.6** |
| Core gameplay | 21.5 | 11.4 | 4.5 | 4.6 | 2.9 | 2.2 | 7.5 | 6.4 | 13.0 |
| World and map content | 1.6 | 34.5 | 74.8 | 22.9 | 12.2 | 16.0 | 22.2 | 36.3 | 6.2 |
| 3D: GLASS, figures, models | 0.0 | 3.0 | 2.9 | 55.2 | 45.8 | 49.2 | 46.7 | 23.8 | **37.0** |
| Vehicles | 0 | 2.2 | 2.4 | 3.6 | 3.3 | 0.9 | 0.6 | 2.1 | 5.4 |
| Broadcast and sports | 10.0 | 13.1 | 4.8 | 1.1 | 14.8 | 4.7 | 7.2 | 7.8 | 8.7 |
| Audio and music | 18.5 | 23.1 | 0.3 | 2.0 | 11.0 | 23.3 | 3.5 | 12.4 | 4.0 |
| Client UI | 36.4 | 5.3 | 2.6 | 3.2 | 4.1 | 1.6 | 7.3 | 4.7 | 12.4 |
| Tooling, gates, docs | 6.0 | 5.1 | 3.1 | 4.5 | 2.3 | 1.6 | 3.7 | 3.5 | 8.9 |
| Infra and ops | 2.9 | 0.6 | 0.3 | 0.5 | 0.8 | 0.1 | 0.9 | 0.5 | 1.4 |

- **3D took over on 2026-09-08**, with "the GL spike, part one" (`f02dc23a0`) and "GLASS 2, stage one" (`7c2ba8122`). In code-only churn, 3D's share by month is 0, 10, 15, 61, 47, 63 and 60%.
- **goals.md came after the shift, not before it.** It has one commit, `1b13db25d` on 2026-10-01, inside a working-tree batch. After it landed, the orders' share of churn fell and 3D's rose.
- **The other pivots:**
  - June: client UI and core systems.
  - July and August: the Wildlands and the Scarletwastes.
  - October: broadcast and sports (Deadball, the CPhL).
  - November: generated music (about 140k lines of song JSON).

## What's in good shape

- **The CODEX pipeline.** Git is the only writer of prod content, a push to `main` is the deploy, and CI backs prod up, applies the schema, imports and regress-gates.
- **The simulation is deep.**
  - Four disciplines are built: Mastery, augments, mutations and Nullcraft.
  - Survival, weather, the power grid, unrest, stealth, wanted and jail are built.
  - Full-loot corpses are real: `spawnPlayerCorpse` in `server/engine/gameLoop.js`.
- **The faction writing is strong where it exists.** The crossover at slot 7, slot 10 as the irreversible act, lapse with the price shown first, and the arc floor.
- **The free tier holds.**
  - Neon transfer is at 1.9% of the limit, 63% of the way through the cycle.
  - The August overrun (115× pace on 1 September) is fixed.
  - The boot payload went from about 20 MB to 4 MB.
- **Engineering discipline.**
  - `imports:smoke` and the parse gate pass across about 2,600 files, and only 4 client files go unimported (scripts use all 4).
  - There are 5 runtime dependencies.
  - The scheduler idle-gates by default, and only 2 tasks opt out.
  - The ratchet gates work: in `gl/core`, shader-compile copies went from 14 to 8 and lost-context copies from 7 to 0.
- **The server's engine and content are cleanly split.** Only a few zone-id literals remain (below).

## Findings, most important first

### 1. Priority #1 has stalled (open)

- No quest file has been added to `content/quests/` since **2026-09-04**: `git log --diff-filter=A -- content/quests`.
- Ladder slots filled, out of 40, read from the `*_arc` values the quests set:

  | Order | Slots | Notes |
  |---|---|---|
  | Long Watch | 1–16 | |
  | Ascendants | 1–17 | |
  | The Null | 1–6 | |
  | Exodus | 1–6 | Plus five Terminus quests on `term_arc` |
  | Wildblood | none | Its six quests run on `wildblood_trust` |

- Only `content/orgs/ideology_long_watch.json` and `ideology_ascendants.json` carry `arc_flag`, so members of the other three orders get no standing floor. That's the "joined but never lived in" case [systems-ideologies.md](../systems-ideologies.md) describes.
- Renounce has no verb.
- **Effect:** after about 15 hours the game stops being a progression and becomes a set of side careers: flight contracts, trucking, corps, storefronts, vehicles and betting.
- **Fix:** add `arc_flag` to the Null, Exodus and Wildblood orgs, write Wildblood's slots 1–10, and take the Null and Exodus to slot 10. Quests are data, so this costs writing time, not engineering.

### 2. Full-loot PvP has little to loot (open)

- About 9 weapon items and 12 armour items exist among 951 (`"type"` counts in `content/items/`). There are no gear tiers, and there are 73 enemy types.
- Against that: 222 building models, 54 vehicle meshes and 168 media graphics.
- A death only matters if you lose something.
- **Fix:** a tier pass of about 40 weapons and 30 armour pieces across three tiers, tied to the enemy loot tables.

### 3. No sign of real players (open)

- The usage watch records about 0.2–0.3 world loads a day.
- The feedback system is built, but nothing in the repo shows a report being acted on.
- `reports/` held only code audits, and no commit message mentions a player report.
- **Fix:** get five to ten people playing, and read the feedback inbox once a week.

### 4. Deploys were red for 13 days with no page (the outage is over; the alerting is open)

- `deploy-content` failed on every run from 2 to 15 December, about 30 in a row, so nothing reached prod.
- The cause was one order-dependent check out of 13,616: `flight: street actors … feed=3 world=2`, which counted NPCs but not the suite's own player.
- The pre-push hook passed locally throughout, and the Discord notify step fired on every run.
- It has been green since the 19th, apart from one failure that evening.
- **Why nobody noticed:** the usage-watch band is WATCH every day by design, because the keepalive keeps `render.instanceHours` at 0.992. An alert that never changes teaches people to ignore it.
- **Fix:**
  - Page after two failed deploys in a row.
  - Count the expected 744 instance hours as normal, so the band can go green.
  - Check Render's bandwidth limit, which the code marks `unverified`.
  - Fix or quarantine a flaky check within a day, rather than leave the deploy red.

### 5. Working-tree dumps instead of commits (open)

- 27 commits are titled "Land the working tree…" or "tree-wide WIP", several of them landing "peers' WIP". The biggest:
  - `00361b3ed`: 16,380 files
  - `3109f81d7`: 1,339 files, +45k lines, and the removal of GLASS 1
  - `7c7e8f84b`: 1,062 files
- Since October, 38 commits touched 100 or more files and 15 touched 500 or more.
- 24 PRs have ever been opened, and #84 is the first since 3 November. All 8 reverts in history are from June and July, before the pattern started.
- These commits can't be bisected or reverted, and they lose who wrote what.
- **Fix:**
  - One feature per commit, under its own author.
  - A short PR for anything over about 200 files or touching an engine seam.
  - A pre-push warning above about 50 files, or above 1,000 lines in one client file.

### 6. `windshield.js` is growing again (open)

- Line count at the start of each month:

  | Aug | Sep | Oct | Nov | Dec | Dec 20 |
  |---|---|---|---|---|---|
  | 9.3k | 20.3k | 73.9k | 60.3k | 59.8k | 64.5k |

- 2,727 of December's lines came in one commit (`4e5e8afea`).
- It holds 1,266 top-level functions, 281 top-level `let`s and 529 `// ──` section banners, and 44% of its lines are comments.
- It was the most-edited file of the last 60 days: 108 commits and 25k lines of churn.
- The region arms import back from it (`downtown.js` takes 73 names), which makes the cycle `glass/models/index.js:4-6` documents.
- `freelook-view.js` is heading the same way: 3,660 lines on 1 December, 8,867 now.
- `.git` is 298 MB, largely because of this file: 543 versions, 1.5 GB uncompressed.
- **Fix:**
  - A line-count ratchet gate on both files.
  - Move the sections with no shared state out first: truck-cab gauges, festive lights, traffic signals, fauna.
  - Give the region arms a small `glass/arm-api.js` to import from instead.

### 7. The guiding docs are out of date and too big (partly fixed)

- **Fixed in #84:**
  - goals.md priority #3 asked for "GLASS 2 over GLASS 1" after GLASS 1 was removed.
  - The [systems-faction-arcs.md](../systems-faction-arcs.md) status said both first ladders stopped at slot 10.
- **Open, ghost references:**
  - 21 docs still describe GLASS 1. [glass-notes.md](../reference/glass-notes.md) still calls it "the last resort after a lost context".
  - 12 docs describe `room-stage.js` as live, though it was deleted on 2026-12-08. One example is `systems-broadcast.md:209`.
- **Open, the README:**
  - "What's built" was last refreshed 2026-09-03 and says 137 plugins; there are 173.
  - "What's next" still says a flat has no picture.
- **Open, where content lives:**
  - The README's Architecture section and CLAUDE.md's first core rule say content is edited through the dev panel.
  - [content-pipeline.md](../content-pipeline.md) and CLAUDE.md's schema section say git is the only writer.
- **Open, proposals:** of 154 files in `docs/proposals/`, about 77 are fully built and 54 partly built, and only 9 are pure design.
- **Open, CLAUDE.md:**
  - It's 8,743 words, about 12k tokens loaded into every session, with 97 dated `2026-` mentions.
  - It was cut to 3.8k words in September, was back to 4.7k by 30 October and 7.6k by 25 November.
  - 62% of it is the World & place and Systems indexes, with single entries up to 199 words.
- **Fix:**
  - A gate that fails when a doc names a backticked file path that no longer exists.
  - A staleness warning on goals.md and the README's What's Next.
  - Move built proposals into `systems-*` or `reference/`.
  - Cap CLAUDE.md at about 3k words, with one-line index entries and dated history moved to the docs themselves, and ratchet its word count.

### 8. The push gate is expensive (open)

- There are 333 gates in 15 groups, and the manifest changed in 68 commits in the last 60 days.
- The shapes group alone took 8m21s wall time and 31 minutes of CPU. `shapes/figure.mjs` (69.5 s) and `diamond-smoke` (60.7 s) are at or over the 60 s budget.
- Every push runs all of it, and deploys take 13–24 minutes.
- **Fix:**
  - Run only the groups whose inputs changed, and keep the full run for CI.
  - Merge overlapping smokes.
  - Split `tests/regress.js` (7,550 lines) by layer.

### 9. The client carries Architect-only code (open, low)

- **The server is nearly clean.** What's left:
  - `'zone_start'` at `world.js:1632` and `gameLoop.js:860`
  - `'zone_the_inbetween'` at `new-player.js:81` and `commands/world.js:1264`
  - `'zone_residential_lobby'` at `world.js:48` and `apartments.js:450`
  - Coldwater text in `motd.js`
  - the `dresscyd` verb at `commands/world.js:1493`
- **The client is not:**
  - 19k lines of region arms
  - 14 Architect plan files in `client/shared/` (coliseum-plan, works-plan, solenne-plates, yacht-hull, cphl-crests and others) that `windshield.js` imports directly
  - 62 place or NPC name strings outside comments, 30 of them in `tagCatalog.js`
- A second game would replace about 55–60k client lines.
- **Fix:**
  - Move the start, limbo and lobby zone ids into config rows.
  - Have the plan files and arms register into GLASS rather than be imported by it.

### 10. Plugins import each other both ways (open, low)

- 280 import statements cross plugin boundaries, making 147 plugin-to-plugin links.
- 12 pairs go both ways. Among them: flight↔tablet, flight↔trucking, flight↔roomstage, broadcast↔flight, broadcast↔surveillance, fishing↔powerboat, cooking↔workspace and jobboard↔quests.
- `flight` receives the most (43 inbound), and `tablet` reaches out the most (44 outbound).
- `plugins/broadcast/index.js` grew from 11.4k to 14.1k lines since October, with 426 top-level functions. It also has 18 awaited queries inside loops, worth a look.
- **Fix:**
  - A ratchet on cross-plugin imports.
  - Move shared pieces (flight state, powerboat physics) into engine registries or `client/shared/`.

### Smaller items

- **Fixed in #84:**
  - `ws` 8.21.0 had a high-severity pong DoS advisory (GHSA-37g9-w4hg-h9qr); it's now 8.23.4.
  - `render.yaml` builds with `npm ci`. The live service was made by hand, so its dashboard needs the same change.
  - Stray root files are gone: `write` (a committed grep output), `pick.patch` and `mr.json`.
  - The September code audits moved from `reports/` to `docs/reports/`.
- **Open:**
  - `server/models/temp/` holds 10 one-shot seed scripts. It stays while `schema.js` points at `drop-craft-time.js`.
  - `server/mailer.js` is in `.gitignore` but tracked.
  - package.json has no `engines` field.
  - `clamp` is defined in 84 files, `lerp` in 46 and an HTML `esc` in 40, in at least 5 versions, some of which don't escape quotes. None are used inside attributes today.
  - Generated binaries are committed: the Lite bake (114 MB over 20 commits), `docs/reports/glass-bench-2026-12-06.html` (2.6 MB) and `.opus` files. Consider LFS, or baking in CI.

## Recommended order for the next quarter

1. **Decide what the game is, and make goals.md say it.** If 3D is the product now, say so and drop the "no graphics-first client" non-goal. If it isn't, cap 3D work until the orders catch up.
2. **Write content for the orders** (finding 1).
3. **Add a gear tier pass** (finding 2).
4. **Get players, and read their reports** (finding 3).
5. **Fix the process:**
   - deploy paging and the usage band (finding 4)
   - one feature per commit (finding 5)
   - the `windshield.js` ratchet (finding 6)
6. **Prune:**
   - CLAUDE.md, the ghost references and the proposals folder (finding 7)
   - running gates by what changed (finding 8)
