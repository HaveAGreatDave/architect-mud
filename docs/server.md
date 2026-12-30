# Server Overview

## What the Server Is

A single long-lived Node.js process. It owns everything: HTTP file serving, WebSocket connections, the game loop, the in-memory world state, and all database writes. There is no separate worker or job queue — the process is the game.

On startup (`boot()` in `index.js`), it runs in order:

1. `loadMisSettings()` / `loadEmailVerificationSetting()` — server settings from the DB
2. `initWorld()` — loads zones, NPCs, doors, furniture, orgs, spawn templates, and apartments from Postgres into memory, then reconciles apartment door locks and NPC homes vs. ownership
3. `loadRecipes()` / `loadDrugs()` / `loadItems()` / `reloadCrimes()` / `reloadAliases()` / `loadMutations()` / `loadBanterLibrary()` — content definitions into memory (`loadItems` populates the `items-cache.js` write-through cache)
4. `loadPlugins()` — scans `/plugins/` and wires up hook/command/route registrations
5. `initEnvironment()` — loads the game clock and weather state, fires `environment.init` hooks (non-fatal if schema not yet applied)
6. `startGameLoop()` — starts all the timed intervals
7. `startKeepalive()` — begins pinging Render `/health` every 10 minutes, whether or not anyone is online, so an idle instance never pays a cold start (deliberately does **not** touch the database, so the Neon compute can sleep)
8. HTTP server listens — behind an `EADDRINUSE` guard that exits rather than lingering as a zombie holding pool connections

In production the biggest of these reads (zones, npcs, furniture, items, connections, power zones, spawn templates, the broadcast joins) go through `packedRows()`, which returns a compressed copy from `boot_pack` while the rows still match it. See [architecture.md](architecture.md), "An eighth: the boot pack".

**Note:** there is no `migrate()` call at startup. The server never touches the schema on boot — schema changes are applied deliberately with `npm run db:schema`.

---

## The Two Sources of State

**Postgres (source of truth):** Player accounts, stats, skills, inventory, items on the ground, zone definitions, NPC definitions, enemy templates, spawn rules, the world clock. Anything that needs to survive a server restart lives here.

**In-memory (`world.js`):** The live, fast-moving state the game loop needs every second — which players are in which zone, enemy HP, enemy aggro targets, spawn cooldowns, corpse expiry. This is populated from Postgres at boot and kept in sync during play. Enemy instance HP is *never* persisted — if the server restarts, all live enemies vanish and `tickSpawns` rebuilds them within 10 seconds. Player corpses *are* persisted (`player_corpses`, 60-minute expiry) and reloaded at boot.

The in-memory cache is a single module-level object in `world.js`:

```js
const world = {
  zones: new Map(),      // zoneId -> zone object (includes .players, .enemies sets)
  players: new Map(),    // playerId -> live player object
  enemies: new Map(),    // instanceId -> live enemy instance
  npcs: new Map(),
  corpses: new Map(),
  spawnTimers: new Map(),
  apartments: new Map(), // zoneId -> apartment row
  doors: new Map(),      // id -> door row; ONE fixture per connection (see getDoorForEdge)
  connections: new Map(),// id -> connections row (authored links; anchors every door)
  orgs: new Map(),       // + orgMembers / zoneControl / orgAssets / orgVentures
  maps: new Map(),       // mapId -> maps row (parent_zone_id links interior to overworld tile)
  furniture: new Map(),  // id -> furniture row (write funnel keeps it in sync; DB stays SoT)
  regions: new Map(),
  transientZones: new Set(), // synthetic non-DB zones injected at runtime
};
```

**Doors resolve through `doorOnLink(fromId, direction, toId)` / `getDoorForEdge(fromId, toId)` in
`world.js` — never by scanning `(zone_id, exit_dir)` yourself.** A door is a fixture on an authored
connection, so a link has exactly one and both of its endpoints find the same one; the near-then-far
fallback that used to be written out at every call site is inside those two functions now, kept only
for transient zones, which have no connection rows by construction. See
[map-pipeline-spec §6.3](proposals/map-pipeline-spec.md).

Several of these Maps are read tiers with a **mandatory write funnel** — a raw `UPDATE furniture`/`UPDATE npcs` silently desyncs them. See [architecture.md → Read Tiers](architecture.md#read-tiers-where-data-lives-at-runtime).

### Overrides: runtime state layered over authored content

Two columns are **authored content that runtime also needs to change**, and for both, writing the
content column is a bug with a delay on it — the next CODEX deploy upserts the authored value back
and the change silently reverts. Each has a `runtime`-class override table merged over the authored
value at load, where the deploy cannot reach:

| Authored column | Override table | Merged in | Written by |
|---|---|---|---|
| `zones.exits` | `zone_exit_overrides` | `applyExitOverrides` (load + `reloadZone`) | `addExitOverride` / `removeExitOverride` — generator utility rooms, the yacht gangway |
| `npcs.home_zone` | `npc_home_overrides` | `loadNpcs` | `setNpcHomeOverride` / `clearNpcHomeOverride` — the `SET_NPC_HOME` action, i.e. dialogue and scripts |

The home override is merged **into `entity.home_zone`** rather than just influencing placement, so
every existing reader of "where does this NPC live" (`GO_HOME`, ambient-life home-life/intrusion,
npc-drugs, mis, emergency) picks it up with no call-site change. It also wins over a stale `zone_id`,
since a relocation is the most recent deliberate statement about where that NPC lives.

Two rules worth knowing before you touch it:

- **Never write `npcs.home_zone` to relocate an NPC.** That column is the *authored* home and is the
  thing the override exists to survive. `zone_id` is excluded from content and so survives a deploy,
  but it is a weak anchor — boot only trusts it if the zone still resolves, and `GO_HOME` would walk
  the NPC back to `home_zone` anyway.
- **Player ownership outranks an override.** `apartments.js` `rehomeNpc`/`clearNpcResidence` *clear*
  the override rather than writing around it — leaving it would drag the NPC back into the owned unit
  at the next boot and the squatter sweep would evict them again, forever.

Anything reading a home out of the **DB** rather than the live NPC misses the merge. `findTurnInNpc`
(quests) is the one such reader and reads `world.npcs` for exactly this reason.

Any engine file that needs world state imports directly from `world.js`. There is no pub/sub or event bus between engine modules — they call each other synchronously or await shared helpers.

---

## The Game Loop

`gameLoop.js` owns all recurring server-side logic. It uses a thin scheduler (`scheduler.js`) that wraps `setInterval` with named cadences, plus one raw `setInterval` for the latency-critical 1-second combat tick.

| Name | Interval | Responsibility |
|---|---|---|
| `tick()` | 1 second | Enemy AI decisions, enemy attacks on players, auto-retaliation, status effect ticks; ends by calling `flushDirtyResources` |
| `stormTick` | 5 seconds | Lightning across the storm field (the server is the single strike authority) |
| `tickSpawns` | 10 seconds | Spawns enemy instances into zones that are below their `zone_spawns` max count |
| `restRegenTick` | 15 seconds | HP/stamina regen while resting — sets `_resDirty`, writes nothing itself |
| `npcBanterTick` | 30 seconds | Two-NPC ambient banter in occupied zones |
| `ambientTick` | 45 seconds | Sends flavor text to occupied zones (via plugin hook or zone's own ambient pool) |
| `minuteTickFn` | 1 minute | Radiation decay, drug decay, fires the `tick.minute` plugin hook |
| `resourceTick` | 1 minute | Hunger/thirst decay, starvation/dehydration damage, heal-over-time, well-fed regen |
| `npcWanderTick` | 15 s | NPC behaviour graphs + idle wandering (`NPC_TICK_SECONDS` in `ai-behaviour.js` mirrors this) |
| `flushDirtyPositions` | 1 minute | Batched write of every moved player's `current_zone`/`stamina` |

Only `tick()` is a raw `setInterval`, and it carries its own `hasActivePlayers` guard because it does not inherit the scheduler's. Everything else registers through `scheduler.js` and is idle-gated automatically (`gameLoop.js:46-70`).

**The idle gate is only as good as `world.players`.** One live player with no socket keeps every gated tick running and Neon awake; one did for 93 hours in October 2026. Two things in `server/index.js` keep it honest. The 30-second WebSocket heartbeat also runs `sweepOrphanedPlayers`, which logs out a live player whose socket has been missing or not open on two sweeps 25 s apart, through the same `logoutLiveSession` the close handler uses. And a `kicked` frame is followed 10 s later by the server closing the socket with code 4001 (`closeAfterKick`), so a client that ignores the kick can't stay live; `client/shared/ws.js` doesn't reconnect after a 4001.

**Same-cadence stagger.** `scheduler.js` spreads subscribers sharing a cadence so a convoy of ticks can't check out every pool connection in the same instant. The gap is `min(200 ms, period / (subscribers + 1))` — **the cap matters**: a flat 200 ms was fine at `'1m'`, but `'1s'` grew to ten subscribers, and 10 × 200 ms is a 2-second spread on a 1-second period. The tail of that list was being scheduled to fire *after* the next tick had already started, so it silently ran at half rate against its own reentrancy guard. Dividing by `(n + 1)` keeps the last subscriber strictly inside the period however many subscribe.

### Posture-driven activities (`activity-tick.js`)

A plugin whose mechanic is "hold a posture and something happens every so often" must **not** register its own `schedule('1s', …)`. It registers with the activity substrate instead:

```js
import { registerActivity } from '../../server/engine/activity-tick.js';

registerActivity({
  posture:   'mining',      // the posture that means "doing this"
  stateKey:  'mineState',   // per-player state field on the live player object
  onTick:    async (player, st, nowMs) => { … },  // while the posture holds
  onAbandon: (player, st) => { … },               // posture lost → clean up + narrate
});
```

One 1-second sweep of `getAllLivePlayers()` serves every registered activity, replacing the six identical timers that scavenging, mining, fishing, butchering, weightbench and work each ran (crafting registered here too, rather than growing a seventh). `onTick` owns its own pacing (its `ATTEMPT_MS` / countdown check) — the substrate deliberately imposes no shared cadence, because the activities genuinely differ. Reentrancy is guarded **per activity**, and activities dispatch concurrently, so a slow resolution in one can't stall the others. Within a single activity, players are processed **in order**, one await at a time — the per-zone loot tables read stock, compute a lazy replenish in JS and write absolute quantities back, so two players working one zone concurrently would both apply the same replenish and duplicate the stock.

`onAbandon` fires when a player still has state but no longer holds the posture (moved, stood, was hit, died). It runs synchronously and is expected to clear the state key, so it fires exactly once.

### Ticks that poll for work (`worklist.js`)

A tick that asks the database "is there anything due?" on a loop is the quietest way to keep a server busy doing nothing. Measured on an idle world, `script_waits`, `jail_prisoners` and `smuggle_orders` were each being polled on a schedule while holding **zero rows between them** — every poll a remote round trip, and round trips on a quiet server are exactly what stops Neon's compute suspending.

Gate those ticks instead:

```js
import { createWorkGate } from './worklist.js';

const gate = createWorkGate({
  name: 'script_waits',
  probe: async () => (await query('SELECT COUNT(*)::int AS n FROM script_waits')).rows[0].n,
});

// in the tick
if (!await gate.shouldRun()) return;

// wherever a row is written
gate.noteWork();
```

**The counter is an optimisation; the probe is the correctness.** The naive version of this — a counter incremented by writers — fails silently and permanently the moment one writer isn't wired: jail sentences never end, parked scripts never resume, and nothing errors. So the gate never trusts the counter indefinitely. Even believing the count is zero it re-probes on `reconcileMs` (default 5 min), which turns a missed `noteWork()` into a bounded **delay** rather than a stall, while still skipping the vast majority of polls. A probe that throws **fails open** and runs the tick.

`noteWork()` is cheap and forgiving — it just marks the gate dirty, so callers never maintain a running total and double-calling is harmless. `noteDrained(n)` is the optional fast path when a tick knows it emptied the queue.

`dailyMaintenance` and `rentCollectionTick` run on the **game** calendar rather than a real interval — both subscribe to the `environment.dayRollover` event, so they track the game-speed knob.

The environment system (`environment.js`) registers on the same scheduler: a **1-minute** clock driver, a **5-minute** brownout check (only while a zone is overloaded or a storm is faulting the grid), and a **30-second** flicker + weather-field advection pass. Its 30-minute and 24-hour ticks are *not* real cadences — the 1-minute driver fires them on **game**-minute boundaries, so date, day-phase and streetlights stay in lockstep with a sped-up day (`environment.js:422-430,841-871`).

---

## Handling Player Input

All player communication goes over a single persistent WebSocket connection. `index.js` manages two maps: `clients` (ws → session) and `playerSockets` (playerId → ws).

Incoming messages are dispatched by `type`:

| Message type | Handler | What it does |
|---|---|---|
| `auth` | `handleAuth()` | Validates credentials, builds the in-memory player object, sends room description |
| `auth_token` | `handleAuthToken()` | Same, but for dev-panel account-switching via a one-time token |
| `auth_remember` | `handleAuthRemember()` | Same, from a "remember me" token (`signRememberToken`, 30 days, revoked on a password change). Replies with a fresh `remember_token`. The client stores the token, never the password (`client/game/js/remember.js`) |
| `auth_guest` | `handleAuthGuest()` | Makes a guest character from a name alone (`role='guest'`, see [systems-guests.md](systems-guests.md)), then the same login path. Always replies with a `remember_token`, the browser's only way back |
| `claim_account` | `handleClaimAccount()` | A signed-in guest gives the character a username, password and email (`claimGuestAccount`). Replies `claim_result` |
| `command` | `handleGameCommand()` | Looks up the live player, calls `handleCommand()` in `commands.js` |
| `dialogue` | `handleDialogue()` | Looks up NPC, resolves the chosen dialogue node, optionally grants items |
| `ping` | inline | Responds with `pong`, also resets the socket liveness flag |

The sign-in messages (`auth`, `auth_token`, `auth_remember`, `auth_guest`, `auth_google`) are refused with `auth_fail` unless they carry `adult`, the version of the 18+ warning the player agreed to: see [systems-adult-warning.md](systems-adult-warning.md).

Four more families sit alongside these in the same `msg.type` chain (`server/index.js:308-380`): shop (`buy_npc`/`buy_many_npc`/`sell_npc`/`sell_all_npc`/`shop_close`), ghost session (`auth_ghost`/`ghost_command`/`ghost_jump`/`ghost_refresh`), client panels (`panel_data`/`panel_watch`/`panel_catalog`), and broadcast viewing (`tv_watch`/`tablet_tv_watch`/`deck_watch`/`tv_schedule`/…).

`handleCommand()` in `engine/commands/index.js` is the main dispatcher — see [commands.md](commands.md) for the full dispatch pipeline. Plugin-registered commands are checked via `fireCommand()` ahead of the engine builtins.

**Broadcasting:** `broadcast(zoneId, message, excludePlayerId, targetPlayerId, excludePlayerId2, excludeSet)` in `index.js` is the single send function (`server/index.js:99-106`). Pass a `zoneId` to send to everyone in that zone; pass a `targetPlayerId` to send to one player; pass neither to send to all connected players. Engine modules receive `broadcast` as a passed-in function or via `setBroadcast()` (`engine/messaging.js:12`) — nothing imports it directly from `index.js`.

**Pointing a player at a thing (`engine/messaging.js`).** Three escalating levels, all
cosmetic — every one of them is a hint the client is free to ignore (motion off, an old
bundle), so the prose must always still read on its own:

| Call | Wire | Lifetime | Use it for |
|---|---|---|---|
| `teachVerb(verb, action, target)` | inline `<span class="verb-teach">` in your own message | shimmers 3× then settles | the **first mention of a verb**, anywhere. The house convention |
| `pointAt(id, action, target)` | `point_at` | rings ripple out of the room-pane link, ~3.6s, then gone | "click *that* one, up there" — announcing a target the prose just named |
| `beaconOn(id, action, target)` / `beaconOff` / `beaconClear(id)` | `beacon` | **sticky** — shimmers until turned off, and is re-stamped after every room re-render (`render.js applyBeacons`) | the object an **onboarding step** is steering you toward, where a player who looked away has nothing left on screen telling them what to do |

**Light ONE thing.** A beacon is a highlight, not a strobe. Two shimmering objects at
once stop reading as "this one" and start reading as decoration, and the player is back
to guessing — which is the problem beacons exist to solve. The prologue's rule: the
attendant shimmers until you talk to him, the terminal doesn't shimmer until his dialogue
has said what it's for (a `PROLOGUE_BEACON` action on that node), and it goes out the
moment it's used.

`action`/`target` must match a room-pane link's `data-action`/`data-target` — furniture is
`examine <name>`, NPCs `talk <name>`, exits `go <dir>`, ground items `take <name>` (see
`commands/describe.js`). A beacon for a link that isn't in the pane yet retries briefly, then
gives up quietly. **Always pair a `beaconOn` with the `beaconOff` on the step that completes
it** — the prologue (`plugins/prologue/index.js`) does this through one `setBeacons(player, […])`
helper that diffs against the previous step, which is the pattern to copy.

---

## Serving the Client (assets + socket)

There is no build step, so `server/index.js` is also the static file server and the only thing
standing between `client/` and the browser. Both halves of that are compressed and cached
deliberately — this is a Render free-plan box whose event loop also carries every WebSocket
message, so a blocking read or an uncompressed megabyte is paid for by everyone already playing.

**Static assets** (`server/index.js`, the `assetCache` block). Files are read **once**, compressed
once, and held in memory keyed by mtime:

- **Brotli with a gzip fallback**, negotiated off `Accept-Encoding`. A running server compresses at
  quality 5, once per file version, because 11 can take seconds on a big file. Render's build step
  uses 11 (`brotliBody`'s `best`): 8% off the whole client and a quarter off `vehicle-meshes.js`,
  for about 90 s of one core. `CLIENT_BUILD_FAST=1` skips it.
- **The 3-D renderer's files are asked for all at once.** They're lazy, so the `modulepreload` hints
  leave them out, and the browser found some 520 of them seven imports deep. The server writes the
  list into the page (`glassGraph` in `server/modulegraph.js`, the `<!--GLASSGRAPH-->` marker), and the
  login screen asks for `now` as it opens and `next` once those are in (`askFor` in `login-city.js`).
  Both come from the import graph, so there's no list to keep up.
- **The browser keeps files across deploys** (`client/game/sw.js`). The build step writes every file's
  hash to a list, served at `/build-files`. A kept file is used only if its ETag carries the hash the
  running build lists, so a deploy downloads what it changed and nothing else. A local server has no
  build, so nothing is kept. `build-cache-smoke.mjs` holds it.
- **Nothing in a fill blocks the loop.** The stat and read are `fs/promises`, both compressions are
  zlib's async forms (the libuv threadpool), and the ETag's SHA-1 is WebCrypto's async digest. The
  sync brotli took 741 ms on `windshield.js`, once per file per deploy, with the world frozen behind
  it. Concurrent requests for a file being filled share the one fill.
- **A PNG with a repeating picture is sent unpacked, inside brotli.** PNG's own compression sees 32 KB back, and
  brotli sees the whole picture. The build step unpacks each PNG (`server/png-repack.js`), compresses it, and keeps
  the result only when it saves a quarter of the file and 40 KB. The pixels are identical, and the ETag is still the
  file's own. The inked face atlas goes from 858 to 349 KB. A browser that doesn't take brotli gets the file as it is.
- **A page fetches one face atlas**, the one its look and screen draw with (`preloadFaceAtlases`, `gl/face-atlas.js`).
  Every page used to fetch all four, 2.2 MB, beside the 3-D code. The half-size copy the hockey players use comes 30 s later.
- **On Render the files are compressed in the build step**, not by the running server. `postinstall` runs `scripts/client/prebuild-assets.mjs`, which writes every body to `vendor/client-build/`; `readPrebuilt` (`server/static-assets.js`) uses it only when its commit is the running `RENDER_GIT_COMMIT`. Compressing at boot with players reconnecting ran the 512 MB instance out of memory. A failed build fails the deploy, so the last good one keeps running. `npm start` also caps the V8 heap at 288 MB; the service has to be started with it. With a build there is no warm-up, and everything below about filling applies to local servers.
- **The boot set is warmed after `listen`** (`warmBootAssets`): the shell, its script and link tags
  and the static module graph, four at a time, so the first visitor after a deploy doesn't wait.
- **JS and CSS are minified as they're served** (`minifyAsset`, esbuild's `transform`, which runs
  in its own process; CSS through its `css` loader). The repo keeps its no-build rule; the wire and
  the phone's parser get the minified bytes. It runs inside the fill, once per file version, before
  compression. Each file gets an external source map, held in the same cache entry and served at
  `<file>.js.map` or `<file>.css.map`; browsers fetch it only with DevTools open. No `format` is
  set, so a classic script's top-level names stay globals. A file esbuild can't parse goes out as
  written, with a `[minify]` line in the log. `styles.css` goes from 171 KB to 78 KB on the wire,
  which was a third of the boot download. Nothing reads a sheet's text back except to inject it
  (`loadCss`), so esbuild's rewrites (`.6` for `0.6`, dropped `0%`/`100%` gradient stops, merged
  duplicate rules) are safe; the computed styles of every element in the shell match.
- **HTML comments are stripped as it's served** (`stripHtmlComments`), after the modulepreload
  marker is replaced. Only the comments go: whitespace stays, because some elements are
  `white-space: pre`. The bodies of `<script>`, `<style>`, `<textarea>` and `<title>` are raw text
  and pass through untouched. The game shell goes from 102 KB to 91 KB.
- **Only text types**, and only files ≥ 1 KB. Running deflate over a `.png`/`.ico` burns CPU to make
  it marginally bigger.
- **`Vary: Accept-Encoding` on anything compressible**, not just what was actually compressed —
  otherwise a shared cache can hand a brotli body to a client that never asked for one.
- **mtime-keyed**, so an edited file is picked up without a restart.
- **A weak ETag from the bytes served**, and `If-None-Match` wins over `If-Modified-Since`. The
  shell's body includes the generated modulepreload block, which changes with the import graph
  while `index.html`'s mtime doesn't, so a date validator kept a stale preload list alive; the
  shell never answers a 304 off the date. A deploy rewrites every mtime, and the hash still lets an
  unchanged file answer 304.
- **JS and CSS are `max-age=60, stale-while-revalidate=600`**, the shell `no-cache`. The window is
  short on purpose: inside it a reload after a deploy runs the old modules once, and a module the
  page had never fetched arrives new beside them.

Measured: the `client/game` + `client/shared` tree is **4.93 MB raw → 1.32 MB brotli (3.7×)**. The
previous code did a synchronous `readFileSync` + `statSync` **per request** — ~82 blocking syscalls
per cold load, each a micro-stall for every connected player.

**The WebSocket** (`new WebSocketServer(...)` in `server/index.js`). `perMessageDeflate` is enabled
and **configured**, not set to bare `true` — `ws`'s own docs warn its defaults fragment memory under
load. A `threshold` of 1 KB lets small status/vitals ticks skip deflate; `memLevel: 7` and a
`concurrencyLimit` keep per-connection memory and zlib work bounded; `clientNoContextTakeover` is on
because clients only ever send tiny commands, so an inbound context costs memory and buys nothing.
Server-side context takeover stays **on** deliberately: consecutive minimaps share ~90% of their
bytes.

Why it matters: a `look` payload measures **34 KB, of which ~97% is the minimap node array** — the
most repetitive JSON in the system. It compresses **17.9× with gzip, 24.3× with brotli**. Idle
socket chatter, by contrast, is noise (~18 KB/min at 20 players), so the win is entirely in
room/movement payloads.

> **Still outstanding:** the minimap is *over-fetched* — every move sends a depth-8 BFS while the
> sidebar renders a 9×9 window. Before trimming it, note the same payload also feeds the
> reachability dimming **and** the void-crossing journey view (`movement.js`, `crossingInnerHtml`),
> so depth cannot simply be lowered.

---

## REST and the Dev Panel

The dev panel communicates exclusively via REST, not WebSocket. All routes are handled by `api/routes.js`, dispatched through the HTTP server's `handleApiRequest()`. Authenticated via a token issued at login for users with `dev`/`admin`/`builder`/`designer` roles.

⚠ **That token is HMAC-signed, and it was not always.** It used to be
`base64(playerId:role:issuedAt)` and nothing more — no signature — so the `role`
in it was simply whatever the holder had typed, and anybody who knew a player id
could mint themselves `admin` and be believed by every route on this page.
Minting, verification and revocation live in
[server/engine/auth-tokens.js](../server/engine/auth-tokens.js); the secret comes
from `AUTH_SECRET` where it is set, and is otherwise generated once and kept in
`server_settings` (⚠ generate it per boot instead and every token dies at every
restart, which on a free Render service is constantly).

⚠ **Verification is SYNC BY CONTRACT** — it runs on every HTTP request, so the
per-player revocation cutoff a password reset writes is held in a Map rather than
read from the DB. The Map is hydrated once in `boot()` by `loadAuthSecret()`,
because a Map alone would resurrect every revoked token at the next restart.

Passwords are scrypt ([server/engine/passwords.js](../server/engine/passwords.js)).
⚠ The old unsalted `sha256` rows still verify and must — there is no way to
re-hash one without the plaintext, which only arrives at a login — so
`verifyAndUpgrade` re-hashes a row on the way through and accounts migrate as
their owners sign in. **Both** login paths use it: `apiLogin` and the WebSocket
`handleAuth`, and most players arrive through the second one.

Dev panel writes (zone saves, enemy edits, etc.) go to Postgres first and then call the appropriate `world.reload*()` function to patch the in-memory cache — changes are live for all connected players immediately without a restart.

---

## The Plugin System

Plugins live in `/plugins/`. Each plugin is a folder with two files:

```
plugins/
  my-plugin/
    plugin.json    -- manifest: name, version, which hooks/commands/routes it owns
    index.js       -- exports: hooks, commands, routeHandler
```

`loadPlugins()` scans the directory at boot, imports each `index.js`, and wires up whatever the plugin declares.

### Extension points

Four are wired by the loader (`engine/plugins.js`), plus specialized actions and Events
registered imperatively at module load. [plugin-standard.md](plugin-standard.md) owns the
full manifest contract; the three below are the ones the loader reads off the manifest.

**1. Hooks** — the most common. A plugin subscribes to named events fired by the engine:

```js
// plugin.json
{ "hooks": ["tick.minute", "zone.describeRoom"] }

// index.js
export const hooks = {
  "tick.minute": ({ broadcast }) => { /* runs every minute */ },
  "zone.describeRoom": (zone) => "A cold wind cuts through the ruins.", // appended to room text
};
```

`fireHook(name, ...args)` calls all subscribers in load order. If any handler returns a non-undefined value, the last such return is passed back to the caller — hooks can inject content, not just react to events.

`gatherHook(name, ...args)` calls the same subscribers but keeps **every** non-undefined return, flattened one level. Use it wherever the question is "what does everyone have to contribute" rather than "what is this value" — senses, and the room description. `zone.describeRoom` was moved to `gatherHook` on 2026-08-01: seven plugins register it and they can co-occur (a tagged wall on an airfield tile is both things at once), so under `fireHook` the last-loaded plugin silently ate the others' line. The hook table below marks which shape each hook uses.

`gatherHookSync(name, ...args)` is that same gather **without the await**, for the callers that
cannot have one. `deriveSurfaceCell` ([plugins/flight/state.js](../plugins/flight/state.js)) derives
~5,300 cells per map-window snapshot and is synchronous all the way down on purpose: making it async
so it could ask one question about one tile would turn a plain loop into 5,300 promises per window.
Same reasoning as the sync registries in **1b** below — on a hot path the cheapest correct thing is a
contract that *cannot* become a round trip, rather than an await everybody promises to keep cheap.

⚠ **SYNC BY CONTRACT, and the contract belongs to the HOOK rather than to the function.** A handler
reached this way may not `await` and may not `query()` — RAM is authoritative, so read the hydrated
world Maps. An async handler's promise is **dropped** (loudly: the loader logs it, because the
symptom is otherwise a blank sign and nothing else). `gatherHookSync` is only safe for a hook where
*every* registered handler is synchronous, which no single handler can guarantee on its own — so a
hook gathered this way has to say so in its own row below. Ten do today: `fuel.prices`,
`wall.tags`, `aa.state`, `venue.lit`, `venue.roof` and `vehicle.contacts`, 
with `vehicle.struck`, `market.pressure`, `freight.hazard` and `freight.note`, which are only ever
gathered this way. ⚠ `fuel.prices` and `vehicle.contacts` are gathered
**both** ways (sync from the map window or a view's push, async elsewhere), so their contributors are
held to the stricter of the two.

**1b. Sync contributor registries** — the shape to reach for when the question is
"what does everyone contribute" but the caller is on a **hot path**. A hook is an
`await` into arbitrary plugin code; a registry of plain functions cannot become a
DB round trip no matter what a plugin does inside it. These exist:

| Registry | Owner | Contributor signature | Called from |
| --- | --- | --- | --- |
| `registerStatContributor(fn, owner)` | `condition.js` | `(player, stat) → delta` | `effectiveStat` — every skill check |
| `registerAcuityContributor(fn, owner)` | `senses.js` | `(player, sense) → delta` | `acuitySync` — every move and look |
| `registerArmorContributor(fn)` | `commands/inventory.js` | `(player, bySlot)` mutating in place | `recomputeArmor` — equip/login only, **may** await |
| `registerSwingContributor(fn, owner)` | `combat.js` | `(phase, ctx)` mutating in place | **twice per swing**, both directions |
| `registerSanityResistor(fn, owner)` | `condition.js` | `(player, reason) → 0..1 fraction` | `adjustSanity` — every sanity loss |
| `registerHeatSource(fn)` | `environment.js` | `(zoneId, baseC) → °C bonus` | `getZoneTemperature` — summed into every ambient read |
| `registerAshSource(fn)` | `environment.js` | `(gx, gy) → 0..1`, sync arithmetic only | `getAshAtGrid` / `getZoneAsh`, and so the weather word of a tile: see [systems-weather-extreme.md](systems-weather-extreme.md) |
| `registerCabinProvider(fn)` | `environment.js` | `() → [{ id, on, zoneId, occupants }]` | `cabinTemperature` / the 1m tick — see [systems-survival.md](systems-survival.md#vehicle-cabins) |
| `registerShutProvider(fn, owner)` | `movement-gates.js` | `(player, zone) → { shut, label }` | null | `shutStatus` — every room description, and every tile of the minimap window on every move |
| `registerLockedProvider(fn, owner)` | `movement-gates.js` | `(player, from, dir, to) → { locked }` or null | `lockedOnLink` — every cardinal side of every interior tile in the minimap window |
| `registerStepGate(fn, owner)` | `movement-gates.js` | `({ entity, enemy, from, to, opts }) → { block }`, `{ hold }` or nothing (zone ids) | `moveEntity`, every step an NPC or enemy walks (never a teleport). `block` refuses it; `hold` takes it on, and the owner finishes it |

All except `registerArmorContributor` are **sync by contract**: a contributor
that awaits returns a promise the loop ignores, so its work silently vanishes.
Keyed by `owner`, so re-registering replaces rather than stacks, and a thrower is
skipped rather than taking the caller down.

**`registerVeil`** ([veil.js](../server/engine/veil.js)) hides a place. A plugin answers two questions: `chart`, whether a tile is
left off every map and list, and `sight`, whether what stands at one point can't be seen from another. Anything that lists places asks
`uncharted(tile, viewer)`, and anything that sends a view asks `veiled(x, y, vx, vy)`. The flight window, contacts and
airfield lists, the World Map, the minimap, `gps` and the people in the street all do, so a new view that doesn't ask will show a
hidden place. Sync, and out of RAM. `plugins/cloak` is the only one registered.

**`registerSwingContributor` is the strictest of them** — it may not await, may
not query, and may not send. It is the only place a plugin can observe a swing
while it is still resolving. Two phases: `'pre'` before the to-hit roll (the ctx's
`hitMod` / `damageScale` / `critBonus` / `soakBonus` / `negate` are read back),
and `'post'` after the outcome is known **including on a miss** — which is why it
is not built on `damage-events.js`, whose observers only ever see a wound. Prose
goes in `ctx.lines[]` and the engine appends it to the message it was already
sending; a `sendToPlayer` from a contributor is N websocket writes inside the
tick's enemy loop. With nothing registered the seam allocates nothing and costs
one `Map.size` read. See [combat.md](combat.md).

**2. Commands** — a plugin can own player-typed commands:

```js
// plugin.json
{ "commands": ["ideologies", "rep"] }

// index.js
export const commands = {
  "ideologies": (args, raw, player, broadcast) => ({ type: 'info', message: '...' }),
};
```

`engine/commands/index.js` calls `fireCommand()` ahead of the engine builtins, so a plugin command shadows a builtin of the same name (which becomes dead code — see [plugins.md](plugins.md)).

**3. Route handlers** — a plugin can handle REST requests under a path prefix:

```js
// plugin.json
{ "routePrefix": "/api/myroute" }

// index.js
export function routeHandler(path, method, body, auth) {
  if (method === 'GET') return { status: 200, body: { ... } };
  return null; // fall through to built-in routes
}
```

`routes.js` calls `fireRoutes()` before its own route matching. Return `null` to pass through.

**4. Input matchers** — `registerInputMatcher(pattern, handler)` runs against the raw input line before single-word command routing, for multi-word verbs a `commandName` can't express ("jerk off on", "eat out"). First matching pattern wins.

### Hook reference

Every hook the engine fires, followed by the ones **plugins** fire for each other. **A name in
neither table is not a hook** — subscribing to one costs nothing and does nothing, silently.
(Zone *entry* and combat *hits* are Events, not hooks: `zone.entered` is emitted on the event bus
at `commands/movement.js:441` — see [scripting.md](scripting.md).)

⚠ **Keep both tables complete, because the sentence above is what makes them worth having.** A
2026-09-19 sweep of every `fireHook`/`gatherHook`/`gatherHookSync` call site against this page found
**29 of 59 live hooks missing** — nineteen engine-fired (the whole cooking set, `item.checkFreshness`,
`shop.stock`, `zone.smells`, `zone.sounds`, `sense.acuity`, `tech.targets`, …) and ten plugin-fired,
a class the page had no section for at all. Every one of them was documented in its own system doc
and absent here, so the page was not wrong in detail — it was wrong in the one claim a reference
makes, and a developer trusting it would have concluded that a load-bearing seam did not exist.

| Hook | Fired by | Args | Return value used? |
|---|---|---|---|
| `tick.minute` | `gameLoop.js:372` | `{ broadcast }` | No |
| `player.death` | `gameLoop.js:614` | `(player, killer)` | No |
| `player.respawnZone` | `gameLoop.js:523` | `(player, killer)` | Yes: overrides the respawn zone. A bare zone id, or `{ zone, message, headline, custody, skipOutfit }`: `headline` replaces the "You die" line, and `custody` says somebody has them, so nothing treats it as a corpse left behind |
| `zone.describeAmbient` | `gameLoop.js:632` ambientTick | `(zone)` | Yes — broadcast as ambient text |
| `zone.describeRoom` | `commands/describe.js:1029` | `(zone, player)` | **GATHERED** — every contributor's line is appended to the room description, newline-joined |
| `roomstage.npcBeast` | `plugins/roomstage/index.js` `npcBeastOf` | `(npc)` | **GATHERED, SYNC**, asked only for an NPC with `flags.animal`. The first answer, `{ id, name, cat \| fauna }`, makes a room draw that NPC as the animal (in `beasts`) instead of as a person. plugins/pets answers for a pet. |
| `zone.introLore` | `commands/describe.js:568` | `(zone, player)` | Yes |
| `zone.furniturePanel` | `commands/describe.js:487` | `(zone, furniture, player)` | Yes |
| `zone.furnitureOccupants` | `commands/describe.js:812` | `(zone, viewer)` | **GATHERED** — `{ [furnitureId]: 'label' \| ['label', …] }` merged across contributors. The **in-use** counterpart to a seat with somebody on it: a piece a plugin has claimed (a washing machine mid-cycle) is promoted to the same "The X is taken (…)" prose the engine already writes for `sittingOn`, and its free siblings still count off in the Furniture line. ⚠ Keyed by furniture **ID**, unlike seat occupancy, which resolves by NAME and is therefore attributed to the first row of each name — four same-named machines are four separate claims and any of them can be the busy one. Fired once per look, not per row. |
| `visibility.perceive` | `commands/describe.js:363`, `combat.js:25`, `environment.routes.js:82` | `(perceiver, vis, zone?)` | Yes — the perceiver's effective light |
| `movement.edge` | `commands/movement.js:356` | `{ player, zone, direction, broadcast, opts }` | Yes |
| `movement.arriveMessage` | `commands/movement.js:478` | `{ player, fromZone, toZoneId, direction, arrivalDir, defaultMessage }` | Yes |
| `npc.talk` | `commands/social.js:25` | `{ player, npc, broadcast }` | Yes |
| `dialogue.synthetic` | `index.js` `handleDialogue` | `{ player, npcId, choice, optionIndex, broadcast }` | Yes — the next dialogue frame, sent verbatim. Fired only for an `npcId` containing `:`, i.e. one no `npcs` row can own, so a plugin can hold a conversation with something that does not exist (see plugins/trip). Claim your own prefix and return `undefined` for anyone else's. |
| `speech.transform` | `commands/social.js:73` | `{ player, text }` | Yes — replaces the spoken text |
| `player.say` | `commands/social.js:79` | `{ player, text, zoneId, broadcast }` | No |
| `npc.request` | `plugins/parley/react.js` `requested` (sync, `gatherHookSync`) | `{ player, npc, parsed }`, `parsed` being parley's reading of the line (`text`, `act`, `topic`) | **GATHERED**, first answer wins: `{ line, key, ended }` says the line asked for something this plugin does, and `line` is what the NPC says instead of small talk. ⚠ **Sync by contract**: start anything slow and don't wait for it. `plugins/gametable/chess-talk.js` answers for a chess regular asked for a game |
| `npc.heard` | `commands/social.js:229` (sync, `gatherHookSync`) | `{ player, npc, text, broadcast }` | Yes: any non-null result claims the line. The plugin has answered it, and the stock chitchat for that NPC is skipped (plugins/parley) |
| `npc.streetPose` | `street-actors.js` `tally` (sync, `gatherHookSync`) | `(npc)` | **GATHERED**, first answer: what a plugin has an NPC doing on their street tile, sent on their street actor as `b` for GLASS to draw. plugins/beach: `{ k, u, v, ou, ov, r, sx, sy, p, w, t, d }`, sunbathing, wading or swimming, with the parasol and the towel (windshield.js `beachPlace`). plugins/streetcred: `{ k: 'post', f, a }`, a street dealer minding a spot, which glass/street-life.js holds them at (leaning on the wall if there is one, `f` the way to face on open ground, `a` where along the wall). plugins/patrol: `{ k: 'shake', by, kind, t, n, down }`, being shaken down by the officer whose street token is `by`, and `down` once a rough-up has put them on the pavement (windshield.js `shakeTake`). Sync, from RAM; asked for every NPC on the surface each tally |
| `npc.streetRegard` | `street-actors.js` `streetActors` (sync, `gatherHookSync`) | `({ npc, viewer })` | **GATHERED**, first answer: how an NPC on a `post` takes this one viewer, sent as `r` on their street actor: `'stare'` (eyes on you while you're near) or `'nod'` (a chin-up when you first come close), read by gl/street-hd.js. plugins/streetcred answers from the viewer's hydrated flags (their trust and street cred). Sync; asked per viewer, only for actors on a post |
| `npc.dressedFor` | `commands/world.js` `npcClothingLine` (sync, `gatherHookSync`) | `(npc)` | **GATHERED**, first answer: what the NPC is dressed for now (`work`, `home`, `out`, `sleep`, `bath` or null), so the examine line names what a room draws them in. plugins/roomstage answers from `occasionOf`. Sync, from RAM |
| `player.appearanceNotes` | `commands/world.js:312` | `{ target, viewer, isSelf }` | Yes |
| `item.consumed` | `commands/inventory.js` (consumable path) | `(player, tags)` | **GATHERED**, because one item can carry several handlers' tags (a medkit has `treat_injury` and `treat_frostbite`). Every string returned is appended to the use output. A handler that owns a tag but found nothing to treat returns `{ idle: line }` instead, and an idle line shows only when no handler returned a string (the last one wins), so a kit that thawed your hands doesn't also say nothing needed it. |
| `player.appearanceMisNotes` | `commands/world.js:351,386` | `{ target, viewer, isSelf, broadcast, naked, … }` | Yes |
| `furniture.describe` | `commands/world.js:476` | `(furniture, player)` | Yes |
| `furniture.acts` | `furnitureActions.js` `furnitureActs` (**sync**) | `(furniture)` | **GATHERED**: `{ verb, bare }` per verb no tag or flag can gate, for the room's card |
| `room.glass` | `plugins/roomstage` `viewPayload` (**sync**) | `(zoneId)` | **GATHERED**, first result used: what's over a room's glass for its `room_view`, `{ down, scene, level, lit, paint }` (plugins/envcontrol's shutters and blinds). ⚠ **Sync by contract**: it's asked every time a room is opened, so a handler answers from RAM (the furniture cache) |
| `room.boards` | `plugins/roomstage` `piecesOf` and `room.boardChanged` (**sync**) | `(zoneId)` | **GATHERED**, merged: the position on each chess table in a room, `{ [furnitureId]: { board, turn, last, practice } }`, or a poker felt's public state (`GameTable.roomState`: board, pot, seats, `poker: true`), which gl/room-poker.js draws (plugins/gametable, the real game or the regular's practice game), or a list chalked on a slate (`{ roll: { head, rows } }`, plugins/jail). The room walked in GLASS draws it on the table's `games` piece. ⚠ **Sync by contract**, answered from RAM |
| `room.pieceState` | `plugins/roomstage` `piecesOf` (**sync**) | `(zoneId)` | **GATHERED**, merged: what a plugin says a room's pieces are showing now, `{ [furnitureId]: { ...fields } }`, laid over each piece as it's drawn (plugins/pets: a feeding station's `food` and `water`, 0 to 1, which gl/room-decor.js `petbowl` draws). A plugin that changes one emits `furniture.changed` with its id. ⚠ **Sync by contract**, answered from RAM |
| `room.barred` | `plugins/roomstage` `locksOf` (**sync**) | `(fromZoneId, toZoneId, player)` | **GATHERED**, first answer: a door this one player may not go through, `{ name? }`, or nothing. They're sent it shut, locked and with nothing to hack, whatever it is to anybody else (plugins/yacht: a visitor at the Echelon's private rooms). It's the picture only: a move gate has to refuse the step. ⚠ **Sync by contract**, answered from RAM |
| `room.plumbing` | `plugins/roomstage` `viewPayload` and `room.plumbingChanged` (**sync**) | `(zoneId)` | **GATHERED**, merged: water that moves in a room, `{ [furnitureId]: { shower, by } | { level, tint, poop, stream: { by, seated, strength }, flushed } }` (plugins/bodily `plumbingOf`). A room draws it with gl/room-plumbing.js. ⚠ **Sync by contract**, answered from RAM |
| `room.tablePeople` | `plugins/roomstage` `peopleIn` (**sync**) | `(zoneId)` | **GATHERED**, flattened: who sits at a card or chess table, each `{ id, name, npc, posture, on: chairId }`, and its dealer `{ dealerAt: tablePieceId }` (plugins/gametable). An entry whose id is already in the room's people moves them onto that chair; any other is added (a gambler seated at a self-dealt table without walking over, a hired dealer). ⚠ **Sync by contract**, answered from RAM |
| `watch.furniture` | `plugins/interactions` and `plugins/broadcast` `cmdWatch` | `{ player, args }` | Yes: a set another plugin draws claims `watch <it>` before the TV panel does (the stands' big screen) |
| `door.describe` | `commands/world.js` `describeDoor` | `(door, player)` | **GATHERED** — each contributor's line is appended to `examine door <dir>`, above the action links. A gather rather than a fire because a door can carry more than one thing worth reading (a shop's trading hours, a notice, a warning) and none of them overwrites the others. The engine keeps the door and its lock; what a shopfront says about its hours is `plugins/commerce` knowledge and is contributed from there. |
| `forcefield.gate` | `apartments.js:144` | `{ player, zoneId }` | Yes — a non-empty return blocks the forcefield |
| `drug.used` / `drug.overdose` | `drugs.js:520,541,570` / `:479` | `{ player, drug, potency\|lethal, broadcast }` | No |
| `player.create` / `player.login` | `api/routes.js:612,696` | `{ id, handle, username?, role }` | No |
| `zone.create` / `zone.update` / `zone.delete` | `api/routes.js:926,959,984,1973` | `(id, body)` / `(id, deletedIds)` | No |
| `environment.init` | `environment.js:361` boot | `{ setWeatherState, setCurrentPrecip, climateProfile, registerWeatherField, registerWeatherFieldSnapshot, registerWeatherFieldAdvance, registerWeatherEventStep, registerWeatherEventTrigger, registerWeatherRegionRefresh }` | No |
| `environment.advanceWeather` | `environment.js:1039` 24h tick | `{ setWeatherState, rollAndSetCurrentPrecip, getHUDPayload, broadcast, currentForecast, currentDate, climateProfile }` | No |
| `environment.tick30m` / `environment.tick24h` | `environment.js:1002,1047` | payload + `{ setCurrentPrecip, getHUDPayload, broadcast }` on 30m | No |
| `environment.sunrise` / `environment.sunset` | `environment.js:1004,1005` | payload | No |
| `environment.weatherChange` | `environment.js:1048` | `{ weatherType, tempC }` | No |
| `vehicle.crewed` | `environment.js` `pulseEpicentre` (**sync**) · `plugins/weather/index.js` on `weather.empPulse` | `()` | **GATHERED** — `{ mapId, x, y, knockOut(untilMs) }` per crewed vehicle. Where an aircraft, a rig or the Echelon IS, and how to take its electronics out. Answered by flight, trucking and yacht. ⚠ **CREWED, not merely existing** — this list also decides where an EMP pulse can LAND, so an empty airframe on a ramp would be an epicentre rolled onto furniture. ⚠ **SYNC BY CONTRACT on the engine side** (`gatherHookSync` inside `pulseEpicentre`): contributors answer out of their own RAM registries with no `await` and no `query()`. See [systems-weather-extreme.md](systems-weather-extreme.md) |
| `environment.recalculateForecast` | `environment.js:2284,2324` | `{ setWeatherState, climateProfile, currentDate }` | No |
| `environment.scheduleForecastDay` | `environment.js:2341` | `{ forecastDay, weatherType, tempC, windKph, humidityPct, setWeatherState, currentForecast }` | No |
| `environment.weatherFieldSync` | `environment.js:2310` | `{ forecast0 }` | No |
| `item.checkFreshness` | `commands/inventory.js:793,1615,1705,1958,2034`, `commands/world.js:598`, `vendor.js:886` | `(item, player)` | Yes — `{ state }`; `'spoiled'` is read by eat, by the shelf cull and by the storefront display. Fired on examine, eat, stow and pull, which is what makes decay lazy: there is no tick, and the answer at the moment you look is the one a tick would have given ([plugins/preservation](../plugins/preservation/README.md)) |
| `stock.spoilCheck` | `vendor.js:856` delivery pass | `{ mintedAt, preserves, … }` | Yes — a **pure**, query-free "could this have gone off?" gate. It decides only whether the real per-row question gets asked, so a fully-stocked shop costs zero reads on the daily tick. Deliberately optimistic: it can only ever under-report |
| `shop.stock` | `vendor.js:251` | `{ stock, npc, playerId }` | No — contributors **mutate `stock` in place** (the shopping-list plugin marks whatever satisfies a listed ingredient class) |
| `item.checkCooking` | `commands/world.js:610` | `({ …item, id: inv_id }, player)` | Yes — `{ text }`, appended to examine as "It's …" |
| `item.describeVessel` | `commands/world.js:594` | `({ …item, id: inv_id }, player)` | Yes — a line appended to examine. What is *in* the mug, from [drinks](systems-drinks.md) |
| `cooking.prepText` / `cooking.restText` | `commands/world.js:619,631` | `(custom_data, player)` | Yes — each a string, appended to examine as "It's …" |
| `cooking.flavour` | `commands/inventory.js:820` | `(custom_data, player)` | Yes — a list of lines printed dim on eating |
| `cooking.restMultiplier` | `commands/inventory.js:814` | `(custom_data, player)` | Yes — a number, default 1, multiplied into the nutrition of a dish that rests |
| `cooking.wellFedMs` | `commands/inventory.js:867` | `(custom_data, player)` | Yes — milliseconds of the well-fed buff, replacing the item's flat 10 minutes |
| `cooking.donenessRisk` | `commands/inventory.js:894` | `(custom_data, player)` | Yes — a 0–1 probability; on a hit the engine applies `food_poisoning` itself |
| `container.view` | `commands/inventory.js:1463` | `{ view, container, player }` | No — contributors **mutate `view` in place**. How a cooking vessel shows its contents as a pan rather than as a bag |
| `container.pull` | `commands/inventory.js` `claimPull`: `pullOne` (pull, take … from, pull all), `cmdPullById` (pullid), `cmdPassById` (passid) | `{ item, container, player, pass }` | Yes: a `{ type, message }` reply claims the row and the engine moves nothing; `type: 'error'` refuses. `undefined` lets the pull go ahead. For a plugin that parks rows it owns in a shared box: the storefront claims `_shopstock_<zone>` rows in a shop's cooler, so a pull is a `pocket` (or the owner's `unstock`) and never a clean take. `pass` is set for passid. Claim only your own owner prefix |
| `zone.smells` | `commands/world.js:1758` | `(zone, player)` | **GATHERED** — a string, or `{ text, strength }`. The canonical gather: a kitchen smells of burnt fat AND the floor smells of piss, and neither overwrites the other. ⚠ Contributors are **in-memory only by contract** ([systems-senses.md](systems-senses.md)) |
| `zone.sounds` | `commands/world.js:1881` | `(there, player, { distance, here })` | **GATHERED** — same shape, but fired for *neighbouring* zones too, so a contributor is asked about a room the player is not in |
| `sense.acuity` | `senses.js:151` | `(player, sense)` | **GATHERED** — each contribution is a number or `{ bonus }`, and they are **summed**. The seam for gear, statuses and augments that sharpen a sense; **nothing subscribes yet** (checked 2026-10-04), so acuity today is the base from `senses.js` alone |
| `enemy.appearanceNotes` | `commands/world.js:987` | `{ target, viewer }` | Yes — a line appended to examining an enemy. The [injury](../plugins/injury/README.md) counterpart to `player.appearanceNotes` |
| `npc.petAttempt` | `commands/social.js` `cmdPet` | `{ player, npc, zoneId, broadcast, spot }` | Yes — **short-circuits the verb**: any non-`undefined` return is the command's whole result, so a plugin can answer `pet` for its own animal ([systems-strays.md](systems-strays.md)). `spot` is where on it (`chin`, `cheek`, `head`, `ears`, `back`, `tail`, `belly`, `paws`), peeled off the end of "pet the cat on the back", or null; plugins/pets weighs its ladder by it |
| `npc.describeAnimal` | `commands/world.js` `cmdExamine` (an animal) | `(npc, player)` | **GATHERED**: each string is a dim line under an animal's description when it's examined (plugins/pets: whether a pet looks hungry or thirsty, worked out from its bowls). Return nothing to say nothing |
| `dream.wake` | `commands/index.js` dream gate | `(player)` | Yes: the reply. `wake` typed by somebody away on a dissociative; whoever sent them brings them back (`trip`) |
| `sleep.dream` | `dreams.js:178` | `(player)` | **GATHERED** — a string or `{ text }` per contributor, folded into the dreamscape |
| `tech.targets` | `nullcraft.js:252` | `(player, ctx)` | **GATHERED** — groups of jammable devices. The seam that keeps the Nullcraft substrate from importing augments or surveillance: `apply()` lives on the target ([systems-nullcraft.md](systems-nullcraft.md)) |

### Hooks plugins fire

Same machinery, fired from a plugin rather than from the engine. The engine knows nothing about
these; the owning plugin is the contract. A subscriber still declares them in its own
`plugin.json` `hooks` array exactly as it would an engine hook.

| Hook | Fired by | Args | Return value used? |
|---|---|---|---|
| `workspace.provider` | `plugins/workspace/index.js:35` | `(player)` | **GATHERED** — each provider is `{ build(), priority }`; highest priority wins the HUD. The seam that let a second provider (`chembench`) land with no change to the workspace plugin or its panel ([preparation-workspace.md](proposals/preparation-workspace.md)) |
| `workspace.view` | `plugins/workspace/index.js:86` | `{ view, provider, player }` | No — **mutate `view` in place** |
| `search.provider` | `plugins/search/index.js:100` | `{ player, zoneId, zone, targetStr, margin, effective, success, … }` | **GATHERED** — what a `search` turns up here. ⚠ It **never pays out**, and a failure is indistinguishable from an empty room ([systems-strays.md](systems-strays.md)) |
| `dig.provider` | `plugins/scavenging/index.js` `runAttempt` | `{ player, zoneId, depth, margin }` | **GATHERED**: something put in the first dig layer that a spadeful turns up before the loot table (a buried dead drop). The first `{ found, message }` ends the dig. Like `search.provider`, it never pays out |
| `vehicle.contacts` | `plugins/flight/combat.js:67` (async) · `plugins/flight/state.js` `worldContactsNear` (**sync**) | `(gridX, gridY, range)` | **GATHERED** — lists of contacts to fold into a view's picture. How trucks and boats appear to a pilot, a driver, a boat, the helm and the free camera without flight knowing trucking or boats exist. Flattened by the gather, so the caller gets contacts, not lists. ⚠ **Sync by contract**: `worldContactsNear` gathers it with `gatherHookSync` on the cab, boat, helm and free-camera pushes, so contributors answer from their own RAM map |
| `vehicle.struck` | `plugins/flight/combat.js` (**sync**) | `({ x, y, r, dmg: [min, max], how, all, player })` | **GATHERED**: lists of `{ name, wrecked, pct }`, one row a ground vehicle the shot hit. Fired by an aircraft's guns, swarm missiles and bombs. `all` is a blast, which hits everything in `r`; without it only the nearest is hit. Answer `undefined` when nothing of yours is there |
| `market.pressure` | `plugins/trucking/index.js` (**sync**) | `(regionId, commodityKey)` | **GATHERED**: a multiplier on what a good costs at that region's depots right now. The product is capped at `PRESSURE_MAX` (1.26), or a good could be bought and sold back in one town for a profit |
| `freight.hazard` | `plugins/trucking/index.js` (**sync**) | `(fromRegion, toRegion)` | **GATHERED**: a multiplier on what a haul down that road pays |
| `freight.note` | `plugins/trucking/index.js` (**sync**) | `(regionId)` | **GATHERED**: a sentence for the depot's boards saying why |
| `map.position` | `plugins/aerialmap/index.js` `positionOf` (**sync**) | `(player)` | **GATHERED**: where this player's vehicle is, `{ x, y, hdg, kind }` in absolute tiles (`hdg` compass degrees), or nothing. The first answer wins. Flight, trucking and powerboat answer it, so the aerial minimap puts a driver or pilot where they are without knowing what a vehicle is. ⚠ **Sync**: it runs once a second for every aerial watcher's party, so contributors answer from their own RAM map |
| `depot.parked` | `plugins/trucking/index.js` `depotPanel` | `(player, zoneIds)` | **GATHERED**: the player's vehicles of other kinds standing in this truck depot's tiles, each a card `{ id, name, typeName, sub, cond, cmd, verb, hire, v }`, where `cmd` is the verb that seats you (null when it can't go) and `v` is the `paintVehicleCard` subject. Drawn on the truck counter's hand after the trucks and listed on its log rung, so a depot keeps any ground vehicle without knowing what it is. The podracer answers it ([lot.js](../plugins/podracer/lot.js) `parkedCards`) |
| `room.vehicles` | `plugins/roomstage/index.js` `viewPayload` and the `room.vehiclesChanged` handler (**sync**) | `(zoneId, player)` | **GATHERED**, first answer: what stands on a depot room's floor, from the shared vehicle stand ([vehicle-stand.js](../server/engine/vehicle-stand.js) `standVehicles`), carried on `room_view` as `vehicles` and sent again as `room_vehicles` on `room.vehiclesChanged`. `{ kind, moveMs, hoistMs, from, label, noun, call, back, lift, mine }`: `lift` is the vehicle out on the floor (`{ id, name, look, board, mine, age, down? }`, ages in ms, `board` the verb that seats you; a truck also carries `variant`, `paint`, `grime`) or null, and `mine` the viewer's vehicles kept there. Trucking (a shed), flight (a hangar), powerboat (a covered slip) and podracer (the racer bay) each answer for their own kind and nothing else. ⚠ **Sync by contract**: every answer is RAM |
| `room.npcTouch` | `plugins/roomstage/index.js` `peopleIn` (**sync**) | `(npc)` | **GATHERED**, first answer: laid over the person sent to ROOM. plugins/consort (life.js): `{ keeper: <player id> }`, who may tickle them with the mouse (freelook-view.js sends `caress <name> <spot>`), and `tickled: true` while a touch is fresh, so everybody in the room sees them laugh and wriggle. plugins/strippers: `{ dancer: true }` on a dancer, whom anybody with MIS on may touch with the mouse (freelook-view.js `owDancerPress` send MIS's `touch <name> <spot>`), and `tickled` while a touch is fresh. ⚠ **Sync**, answered from RAM |
| `mis.npcTouch` | `plugins/mis/index.js` `handleNpcMis` (**sync**) | `({ player, npc, verb, part })` | **GATHERED**, first answer: a willing NPC's own line for the spot touched, in place of MIS's generic one. Asked only when the act named a part. plugins/strippers answers for a dancer in a `mis_ok` (VIP) room. ⚠ **Sync** |
| `room.npcStage` | `plugins/roomstage/index.js` `peopleIn` (**sync**) | `(npc, zoneId, pieces, spec, full)` | **GATHERED**, first answer: where a plugin has an NPC in a room for something of its own, laid over the rest of the person (`{ posture, on, at, face, clip, route }`, or `{ by, i, clip }` to stand them by a doorway: `by` the room it leads to, `i` their place there, or with `press` at a lift's call button; a clip played once from when the server started it carries `clipAge`, ms into it, and isn't talked over), or `{ hide: true }` to leave them out. `spec` is the room's (`roomLayout(spec, pieces)` lays out its floor), and `full()` the same with its doorways and stairwells in, for walking somebody across it. plugins/yacht (crew.js): the Echelon's crew at their work. plugins/stands (crew.js): the ice crew through a break, off their stool, up on the resurfacer, gone with it. plugins/outings (scenes.js): friends at a party stood together in their scene, a clip each. plugins/consort (dance.js): a consort dancing for their keeper, at the room's pole or on its floor, with `manner` (a dancer's set, kept over the one the room would give them). plugins/elevator: whoever's waiting for a lift or riding one, `by` its doors. A change is sent on `room.peopleChanged`. ⚠ **Sync by contract**, answered from RAM |
| `room.viewer` | `plugins/roomstage/index.js` `viewPayload` (**sync**) | `(zoneId, player)` | **GATHERED**, merged into `room_view`: what a plugin has for this viewer in this room. plugins/stands: `tickets` (yours, for a seat door's card) and `rink` (`{ channelId, sport }`, in a room at the rink or one door off one, for the ice drawn under it). plugins/elevator: `lifts`, where each of the building's cars is, whether its doors are open and which call buttons are lit. ⚠ **Sync by contract**, answered from RAM |
| `room.ticketDoor` | `plugins/roomstage/index.js` `ticketDoorOf` (**sync**) | `(zoneId, to)` | **GATHERED**, first answer: the doorway from `zoneId` to `to` is one a ticket opens. `{ inside, price, live, name, cmd, passes(player) }`, or null; `inside` when you're on the paid side, where it stands open. Drawn as a lock (`ticket:<zone>`) whose hologram sells the ticket with `cmd`. It decides nothing: the plugin's own move gate does. plugins/stands: a `flags.ticketed` box |
| `room.tags` | `plugins/roomstage/index.js` `tagsOf`, from `viewPayload` and the `graffiti.tagged`/`graffiti.removed` handlers (**sync**) | `(zoneId)` | **GATHERED**, flattened: `[{ zone, t, r?, f?, spot?, v }]`, the tag on a room's own wall (or its en-suite's), carried on `room_view` as `tags` and sent again as `room_tags`. `spot` is where ROOM aimed it (`{ u, v, y, n }`, metres in the room's frame), absent for one sprayed from the log. ⚠ **Sync by contract**: graffiti answers from its RAM map ([graffiti](../plugins/graffiti/index.js)) |
| `zone.cleaned` | `plugins/cleaning/index.js`, after a floor clean that shifted something | `({ player, zoneId, marks })` | **GATHERED**: every string returned is printed under the cleaning line. jail takes time off a sentence here. Pairs with the `zone.stainsChanged` event (`{ zoneId }`), which `stainZone`, `cleanZone` and the nightly sweep emit and roomstage answers with `room_mess` |
| `room.sheets` | `plugins/roomstage/index.js` `sheetsOf`, from `viewPayload` and the `room.sheetsChanged` handler (**sync**) | `(zoneId)` | **GATHERED**, flattened: `[{ id, set, slot, of, glyph, title, sub, line, ground, ink, accent, pose, seam?, art? }]`, paper hung in the room as a run (`art` the picture it is cut from, `{ src, w, h, cols, inset, height }`): each sheet is one `slot` of a set of `of`. Carried on `room_view` as `sheets` and sent again as `room_sheets` when a plugin emits `room.sheetsChanged` `{ zoneId }`. A sheet's `spot` (`{ wall, along? }`, from `flags.sheet_spot` on its row) pins its set's run to that wall. ROOM hangs a set edge to edge in slot order and plays the join once every slot hangs (`client/game/js/panels/room-sheets.js`). ⚠ **Sync by contract**: posters answers from the furniture cache ([posters](../plugins/posters/sheets.js)) |
| `room.sheetStock` | `plugins/roomstage/index.js` `arrangeSheetStock` (`arrange sheets`, the arrange mode's Posters menu) | `(player)` | **GATHERED**, flattened: `[{ ...sheet, id: 'inv:<row>', inv, name }]`, the rolls this player carries that would hang as sheets, sent as `room_sheet_stock`. [posters](../plugins/posters/index.js) |
| `room.sheetHang` | `plugins/roomstage/index.js` `arrangeSheets`, for each `sheet+<inv>@<spot>` in an `arrange layout` Save | `({ player, zoneId, inv, spot })` | **GATHERED**: `true` from the plugin that hung that inventory row on the wall at `spot` (its run moves with it), `false` when the player doesn't carry it. [posters](../plugins/posters/index.js) |
| `room.sheetPeel` | `plugins/roomstage/index.js` `arrangeSheets`, for each `sheet-<id>` in an `arrange layout` Save | `({ player, zoneId, furniture })` | **GATHERED**: `true` from the plugin that took that hung row down into the player's hands (as `takedown` does), `false` when it isn't one of its sheets. [posters](../plugins/posters/index.js) |
| `aa.state` | `plugins/flight/state.js` `deriveSurfaceCell` (**sync**) | `(zoneId)` | **GATHERED** — `{ s }` for an AA battery's deck tile: 1 manned, 2 under repair, 0 a ruin, carried on the map cell as `aa.s`. ⚠ **Sync by contract**, gated on the `aa` mark ([aa-sites](../plugins/aa-sites/index.js)) |
| `npc.homeward` | `server/engine/ai-behaviour.js` the `HAVE_LIFE` action, every tick off shift (**sync**) | `({ npc, zoneId })` | **GATHERED**: any non-null answer (`{ why }`) sends an NPC with a `home_zone` home instead of wandering, and keeps them there while it holds. ⚠ **Sync and pure by contract**: nothing is stored, so who goes must come off the id and the world as it is (a hash, not a roll). `plugins/ambient-life/shelter.js` answers for bad weather, `plugins/unrest` for a tense or flashpoint block. `plugins/patrons` for a drunk staggering home from a bar (25 minutes from leaving, kept in RAM), `plugins/freetime` for a block at home in their day's plan, `plugins/gametable` for a chess regular who has just agreed to a game. `flags.no_shelter` opts an NPC out of both. Life drivers (outings, beach) run first and aren't asked |
| `npc.outing` | `server/engine/ai-behaviour.js` `HAVE_LIFE`, whenever somebody off shift is about to choose what to do next (**sync**) | `({ npc, zoneId, anchorOf })` | **GATHERED**, first answer wins: `{ zone }` sends the NPC there and settles the home-or-out roll; with no answer the engine flips a coin and wanders. Unlike `npc.homeward` it may roll and store: `plugins/freetime` names the place for this stop of their day and remembers it |
| `npc.hangouts` | `plugins/freetime/places.js`, when a place to go is chosen (**sync**) | `({ npc, anchorOf })` | **GATHERED**: `[{ zone, kind, x, y }]`, places somebody might go in their free time, `x`/`y` the tile on the world map. `npc` null asks for all of them, an NPC for the ones that would have them now. `plugins/patrons` answers with the bars and lounges |
| `npc.homeroom` | `plugins/freetime`'s life driver, every tick for somebody at home in a home of several rooms, and `plugins/gametable/chess-practice.js` (**sync**) | `({ npc })` | **GATHERED**, first answer wins: `{ zone }` is the room of their home they should be in now, and `{ zone: null }` says they'd be out. `plugins/gametable` names the board's room for a regular who has agreed to a game; `plugins/freetime` answers from `flags.home_routine` and the day's plan. A chess regular leaves the board when it names another room |
| `npc.lingering` | `server/engine/ai-behaviour.js` `HAVE_LIFE`, every tick off shift, after `npc.homeward` (**sync**) | `({ npc, zoneId })` | **GATHERED**: any non-null answer keeps the NPC where they are this tick (no roll, no walk). `npc.homeward` beats it, though `plugins/freetime` doesn't send anybody home while something else is keeping them. `plugins/patrons` holds a seated patron, `plugins/freetime` somebody at the place they went out to |
| `room.tvOn` | `plugins/roomstage/index.js` `setOn`, building a room view (**sync**) | `(zoneId)` | **GATHERED**: any truthy answer draws the room's set as on. `plugins/patrons` answers for a lounge set a patron put on |
| `venue.lit` | `plugins/flight/state.js` `deriveSurfaceCell` (**sync**) · `server/engine/ai-behaviour.js` the `VENUE_LIT` AI condition (**sync**, `({ x, y })`) | `({ x, y, id })` | **GATHERED**: `{ on: 1 }` while the show that plays at the venue on that tile is on air, carried on the map cell as `vl`, which lights the Hughson Coliseum's towers ([hughson-coliseum.md](proposals/hughson-coliseum.md)), and what sends Sir Charles to the game. ⚠ **Sync by contract**, gated on `flags.venue_lights` in the derive; the broadcast plugin answers from the set its sports heartbeat keeps |
| `venue.roof` | `plugins/flight/state.js` `deriveSurfaceCell` (**sync**) | `({ x, y, id })` | **GATHERED**: `{ shut: 1 }` while the roof of the venue on that tile is shut for the weather, `{ shut: 0 }` while it's open, carried on the map cell as `vr`, which places the Hughson Coliseum's roof shells ([hughson-coliseum.md](proposals/hughson-coliseum.md)). ⚠ **Sync by contract**, gated on `flags.venue_roof` in the derive; the broadcast plugin answers from the set its sports heartbeat keeps and pushes `venue_roof` when it changes |
| `aircraft.companions` | `plugins/flight/companions.js:45` | `(player, live)` | **GATHERED** — who else is aboard |
| `door.refused` | `commands/movement.js` `engine:door-lock` | `({ player, door, from, to, direction })` | **GATHERED, SYNC.** A locked door has just refused a step, and the first contributor with a `message` supplies the words in place of "The door to the north is locked." Words only: the lock has already decided, and nothing here can let anybody through. An optional `door` (`{ place, hours, lock, dir }`) goes to the client as `door_refused`, which shows the closed sign. `plugins/commerce` answers for a closed shop |
| `shop.neverShuts` | `plugins/commerce/shopdoor.js` `shopClosedFor` | `(zone)` | **GATHERED** — truthy from any contributor means this room has no closing time, whoever trades in it. A shop is DERIVED (an NPC with stock and a timetable whose shift is here), which is right almost everywhere and cannot tell a shopfront from a room that merely has a trader working in it — Fairweather's covered dock indexed as the shipwright's shop and locked at six with the player's boat inside, while her shift is in there because `refit` wants a shipwright beside a covered berth. ⚠ Asked in `shopClosedFor` and nowhere else, because the sync that locks the doors, the refusal and the shut provider all read it, and a carve-out in one of them is a door that says open and refuses. ⚠ **SYNC BY CONTRACT** — the shut provider is asked for every cardinal side of every interior tile in the minimap window ([powerboat](../plugins/powerboat/README.md)) |
| `swim.afloat` | `plugins/swimming/index.js` `syncSwimmer` | `(player)` | **GATHERED** — truthy from any contributor means this body is on top of the water rather than in it. Swimming decides who is treading from what they are **carrying** (a `boat`-tagged item, the flight mutation), which is all it can see on its own — so somebody sitting in a `boats` row was a swimmer to every rule it owns, and the tick bled their stamina until they drowned at the wheel of a working boat. ⚠ **SYNC BY CONTRACT** — asked on every move in the game and once a second for every body in the water, so a contributor answers out of its own RAM registry ([systems-swimming.md](systems-swimming.md)) |
| `hijack.target` | `plugins/surveillance/index.js:1232` | `(player, nameHint)` | **GATHERED**, but the **first** non-null claim wins — a plugin claims its own hijackable thing and returns `undefined` for everyone else's |
| `fuel.prices` | `plugins/fuelstation/index.js:81` (async) · `plugins/flight/state.js:1250` (**sync**) | `(zone)` | **GATHERED** — `{ grade, price, unit }` rows. ⚠ **SYNC BY CONTRACT**: gathered with `gatherHookSync` on the flight path, so contributors must answer out of RAM with no `await` and no `query()` |
| `wall.tags` | `plugins/flight/state.js:1280` | `(cell, gridX, gridY)` | **GATHERED** — `{ t, n }`, what is sprayed on this facade and the wall normal it faces. ⚠ **SYNC BY CONTRACT** — called from `deriveSurfaceCell` for thousands of cells per snapshot, gated on the tile being a building ([graffiti](../plugins/graffiti/index.js)) |
| `ambient.categoryLine` | `plugins/deaddrop/index.js:275` | `{ zoneId, category, npcName }` | **GATHERED** |
| `zone.witnessed` | `plugins/deaddrop/index.js:271` | `{ zoneId }` | **GATHERED** — truthy from any contributor means somebody saw it |

### Plugins cannot do (yet)

- Register their own dev panel UI tabs without editing `devpanel/index.html`
- Be enabled or disabled at runtime — it's add/remove the folder + restart
- Declare inter-plugin dependencies

---

## After Boot

Nothing re-reads the world from the DB unless `world.reloadZone()` (or similar) is called explicitly by an API write. The in-memory cache is the game's working state.
