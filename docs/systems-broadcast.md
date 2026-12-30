# Broadcast System (As Built)

Architect's media framework: scripted channels, live cameras, dynamic news, and VINE-authored broadcast graphs delivered in real-time to players in zones with tuned devices. Players who actively `watch tv` get the full TV panel experience; players in the same room passively hear occasional ambient noise.

Primary server file: [`plugins/broadcast/index.js`](../plugins/broadcast/index.js).  
Dev panel files: [`client/devpanel/js/panels/broadcast.js`](../client/devpanel/js/panels/broadcast.js), [`client/devpanel/js/panels/broadcast-channel.js`](../client/devpanel/js/panels/broadcast-channel.js), [`client/devpanel/js/panels/broadcast-schedule.js`](../client/devpanel/js/panels/broadcast-schedule.js), [`client/devpanel/js/panels/broadcast-themes.js`](../client/devpanel/js/panels/broadcast-themes.js), [`client/devpanel/js/panels/broadcast-graphics.js`](../client/devpanel/js/panels/broadcast-graphics.js).  
VINE schema: [`client/devpanel/js/vine/vine-schema-broadcast.js`](../client/devpanel/js/vine/vine-schema-broadcast.js).  
Game client: [`client/game/js/panels/tv.js`](../client/game/js/panels/tv.js) (the shared renderer behind
both the standalone CRT set and the Tablet TV app — see [Two TV surfaces, one renderer](#two-tv-surfaces-one-renderer)).
Tablet app: [`plugins/tablet/tv-app.js`](../plugins/tablet/tv-app.js).

---

## Schema

Seven tables in `server/models/schema.js`:

| Table | Purpose |
|---|---|
| `media_broadcasts` | Reusable content assets — scripted shows, news templates, ad spots |
| `media_channels` | Channel definitions — number, type, NPC studio zone, offline graphic |
| `media_channel_playlist` | Daily schedule or loop playlist per channel |
| `media_cameras` | Camera placements, recording buffers, streaming targets |
| `media_graphics` | ASCII art and SVG graphic assets referenced by channels and VINE nodes |
| `media_themes` | TV-panel CSS themes referenced by `media_channels.theme_id` (see Themes below) |
| `media_deck_units` | Media-deck light/state backing (see Media Deck & Cassettes) |

### `media_broadcasts`

```
id TEXT PK
name TEXT
description TEXT
category TEXT             — general | news | advertisement | entertainment | emergency | …
tags JSONB                — []
playback_mode TEXT        — scripted | film | sermon | dynamic_news | live_camera | recorded | weather | sports | news | talkshow | morning | gameshow
                            (getCurrentMessage branches on weather/sports/news/talkshow/morning,
                            each assembling a fresh graph from its *_pools column — see
                            Live-Assembled Shows below; anything else plays its stored
                            broadcast_graph or flat message list)
messages JSONB            — [{ text: '...' }, ...] flat fallback list
message_interval REAL     — seconds between messages (default 5)
override_duration REAL    — if set, overrides computed duration
loop INTEGER              — 1 = repeat message list when exhausted
enabled INTEGER
broadcast_graph JSONB     — VINE graph; overrides flat message list when present
fallback_messages JSONB   — ['[TECHNICAL DIFFICULTIES]…', …] — used when NPC host is absent
channel_id TEXT FK        — channel this broadcast is assigned to (informational, not scheduling)
weather_pools JSONB       — line pools for 'weather' mode (forecast graph assembly)
sports_pools JSONB        — line pools for 'sports' mode (play-by-play / announcer)
news_pools JSONB          — line pools for 'news' mode (bulletin assembly from the live news feed)
talkshow_pools JSONB      — line pools + guest personas for 'talkshow' mode
morning_pools JSONB       — line pools + the two hosts for 'morning' mode (world-sourced show assembly)
created_by TEXT, updated_at
```

### `media_channels`

```
id TEXT PK
name TEXT
number INTEGER UNIQUE     — dial number players tune to. **number 0 is not a station**:
                            it's the VCR INPUT on the back of the set, and every media
                            deck in the world points flags.channel_id at that one row.
                            An input channel carries no schedule — see "Channel 0" below
channel_type TEXT         — playlist | news | mixed | live | emergency
station_name TEXT         — display name in TV panel header
theme_id TEXT FK          — references media_themes (optional)
idle_broadcast_id TEXT FK — plays when nothing covers the current time
news_categories JSONB     — ['murder','martial_law',…] — news event filter
loop_playlist INTEGER     — 1 = playlist loops continuously
studio_zone_id TEXT FK    — zone where NPC hosts work; used for presence checks
offline_graphic_id TEXT FK — media_graphics id shown when channel is off-air
schedule_mode TEXT        — VESTIGIAL. Always written 'daily'; the runtime no longer
                            reads it. There is one scheduling model (below), so the old
                            'loop' mode is gone. Column kept so the schema stays additive
commercial_pool JSONB     — broadcast ids eligible as commercial slots (default [])
```

### One scheduling model — the seven-day grid

A channel is programmed exactly one way: `start_time` is **seconds from in-game
midnight** and `days` is a **7-bit mask** (bit 0 = Mon … bit 6 = Sun; 127 = every day).
The server picks the **most specific** slot covering any given second, so a weekday
override needs no gap cut in the every-day grid underneath it.

The old `'loop'` mode — `start_time` as an offset into an endlessly repeating reel —
was removed along with the "Daily mode" toggle and the channel modal's playlist
timeline. `loadChannelRuntimes` hardcodes `scheduleMode: 'daily'`, and the channel
modal now edits **metadata only**: programming belongs to the Schedule tab, which is
the sole writer of `media_channel_playlist`.

In the editor, the every-day grid and a weekday's overrides share **one row**: dashed
low-contrast blocks are the base grid, solid blocks with a day badge sit on top of the
block each replaces. Ghosts are not draggable and are never their own drop target —
dragover/drop bubble to `#sched-timeline`, which reads `clientX`, so a drop landing on
a ghost means "new override here", not "move the base grid".

### Channel 0 — the VCR input, not a station

`number = 0` is the input on the back of the set that whatever deck is under it is
plugged into. **Every media deck in the world shares that one `media_channels` row**,
so it must never be treated as a schedulable channel:

- `isDeckInputChannel(channelId)` (exported from `plugins/broadcast/index.js`) is the
  test; the set is rebuilt from `number = 0` on every `loadChannelRuntimes()`.
- `mediaDeckSyncTick` skips input-channel decks — a VCR plays the cassette somebody
  put in it (`deck_active` / `deck_cassettes`) and answers to no timetable. Without
  this, one schedule would drive every VCR in Coldwater in lockstep.
- The eject path skips its `DELETE FROM media_channel_playlist WHERE channel_id=…`,
  which could otherwise let a tape ejected in one apartment wipe slots a deck across
  town was reading.
- The devpanel Schedule tab lists it as `deck input` and refuses the timeline.

Regress covers the first and last points directly (`vcr:` cases in
`plugins/broadcast/regress.js`).

### `media_channel_playlist`

```
channel_id TEXT FK
broadcast_id TEXT FK
start_time INTEGER        — seconds from in-game midnight (0–86399)
duration_override REAL    — overrides computed duration for this slot only
priority INTEGER          — manual tiebreak; higher wins when slots overlap (default 0)
conditions JSONB          — gate object, e.g. { npc_staff: [npcId,…] } (default [])
slot_type TEXT            — 'broadcast' | 'commercial' | … (default 'broadcast')
days SMALLINT             — weekday mask, bit 0 = Mon … bit 6 = Sun (default 127 = every
                            day). See Weekday Overrides below
```

### Weekday Overrides — one schedule, not two modes

A daily channel has **one** running order, authored once, that repeats every day.
`days` is what lets a single day differ from it without a second schedule existing.

- A slot with `days = 127` (the default, and what every pre-existing row carries) plays
  all seven days. That is the **base grid**.
- A slot with a narrower mask is an **override**. Where two slots both cover the current
  second, the runner picks the **most specific** one — fewest days set. So a Thursday-only
  slot at 20:00 replaces the base grid's 20:00 slot on Thursday, and the other six days
  keep playing the base grid untouched. No gap has to be cut, and nothing is duplicated.
- Overrides layer coarse-to-fine: a weekend slot (2 days) beats the base grid but loses
  to a Saturday-only slot (1 day).
- `priority` is the manual escape hatch and outranks specificity. Equal on both, the later
  `start_time` wins.
- A `0` or missing mask reads as every day, never as "airs on no day" — a bad write can't
  silently black out a channel.

Every daily-schedule read goes through **`_pickDailySlot()`** in `plugins/broadcast/index.js`
— the runner (`getCurrentMessage`), the NPC shift checker (`registerNpcScheduleChecker`),
the dev panel's "what's on now" (`nowBroadcastingFor`) and the viewer's TV guide
(`sendTvSchedule`). Add a new consumer through it, never with a fresh `.find()`, or the
four will disagree about which slot won.

The viewer's TV guide lists **today's** running order: slots that don't air today are absent,
and a base slot replaced by an override is shown only as its replacement.

**Authoring** (dev panel → Schedule tab): the day bar above the timeline picks the scope.
*Every day* edits the base grid; a weekday tab edits that day's exceptions on their own lane,
above a ghosted read-only copy of the base grid — click a ghost to lift it onto that day as an
editable override. Clear and Auto-schedule are scoped to the tab you're on, so wiping
Thursday's exceptions never touches the other six days. A slot's mask is also editable
directly from its popover (the M T W T F S S chips + ALL).

### `media_cameras`

```
zone_id TEXT FK
direction TEXT
is_powered INTEGER
is_recording INTEGER
is_streaming INTEGER
streaming_channel_id TEXT FK
recording_buffer JSONB    — [{ ts, text }, …] capped at storage_limit
storage_limit INTEGER     — default 200
is_damaged INTEGER        — a camera zone reads "working" only when is_powered && !is_damaged
permissions TEXT          — default 'public'
flags JSONB
```

### `media_graphics`

```
id TEXT PK
name TEXT
description TEXT
type TEXT                 — 'ascii' | 'svg'
content TEXT              — raw ASCII art string, or a complete <svg>…</svg> document
tags JSONB                — []
```

The `type` field controls how the content is rendered. `ascii` content is displayed as a `<pre>` element. `svg` content is injected as live SVG markup, centred and scaled to fit the panel.

---

## Runtime Architecture

`plugins/broadcast/index.js` owns the entire server-side runtime. On plugin load:

1. **`loadChannelRuntimes()`** — reads all enabled channels plus their joined playlist from DB, builds in-memory `channelRuntime: Map<channelId, state>`. The state object is the channel row (id/name/stationName/number/channelType/theme/studioZoneId/offlineGraphicId/newsCategories/scheduleMode/commercialPool/idleBroadcast/camera) plus the resolved `playlist[]` + `totalDuration` + `loopOriginMs`, plus per-tick bookkeeping (`wasActive`, `lastMsgKey`, `currentFallbackMessages`, `currentProgramName`, `graphBlackboard`). `plugins/broadcast/index.js:413` (`loadChannelRuntimes`) is the authoritative shape — read it before adding a field.

2. **`loadZoneTunings()`** — reads all furniture with a `flags.tuned_channel` set (joined to the channel by `number`; device type comes from `broadcast_device_type`), builds `zoneTunings: Map<zoneId, Map<channelId, deviceType>>` and `furnitureChannelIndex: Map<furnitureId, { zoneId, channelId, deviceType }>`.

3. **`loadGraphicsCache()`** — loads all `media_graphics` rows (`id`, `name`, `type`, `content`) into `graphicsCache: Map<id, row>` for zero-latency off-air graphic resolution.

4. `setInterval(broadcastTick, BROADCAST_TICK_MS)` — `BROADCAST_TICK_MS = 1000`.

A wall set in a room walked in GLASS is a third client surface beside the CRT popup and the tablet: `panels/room-tv.js` runs `createTvView` on a page bent onto the set, and `setWallTv` routes the panel calls to it while a flat is open (see [room-stage.md](proposals/room-stage.md#television-on-the-wall)). Its page is off the side of the window, so `room-stage.js` works out where a click lands on the picture (`tvPoint`) and presses the button there (`buttonAt`), which is how full screen and the camera buttons work on a wall set. In GLASS that is `owTvPress` in freelook-view.js: standing or seated, with the pointer or with the crosshair under mouse look. The channel list a set gets marks a station `onAir` only when it has a programme on now (`_hasProgrammeNow`), so a set coming on skips one that is between slots.

Every set, on all three surfaces, has a mute and a full-screen button at the bottom right of its picture (`_mountCorner` in tv.js). Full screen takes the whole set, header and buttons with it; a sports view on a set draws no full-screen button of its own (`fullscreen: false`). Mute is `AudioEngine.setTvMuted`: one switch for every set on the page, never saved. It stops the TV speech channels (`tv` and `scene`, not `npc`), tv-category effects and loops, a TV-owned song, and anything tagged `{ tv: true }` (`playSfx`, `loopSound`, `engineNodes`), which is how the rink's effects and crowd, on the sfx and ambient buses, follow it. A new sound a TV plays on a non-TV bus needs that tag.

### `broadcastTick()`

Every tick (1 s):

1. Iterates `zoneTunings`.
2. Skips zones with no players.
3. For each tuned channel, calls `getCurrentMessage(state, nowMs)` (via `_resolveTickMessage`, which gives a pirated/loaded media deck first refusal).
4. If no result (or duplicate key): checks `state.wasActive`. If it was active last tick, fires a one-time `off_air` signal to all watching players (includes offline graphic content and type if set), then sets `state.wasActive = false`. Continues to next channel.
5. If a result arrived: formats via `formatMessage(text, deviceType, zone, style)` and **splits the zone's players** — active TV watchers on that channel get `{ type: 'broadcast', message, channel, style, duration, programName }` (music lines also push `audio_music`; overlays push `tv_overlay`); everyone else gets a `broadcast_ambient` only when the line carries `speech` and the 30-second ambient throttle allows (see Passive vs Active below); media-deck preview watchers separately get `deck_broadcast`. Sets `state.wasActive = true`.
6. Records the beat on `state.lastBeat` (plus `lastScorebug`/`lastGameday` and their timestamps) for catch-up, below.

### Catch-up on tune (`sendCatchUp`)

A channel only pushes when its graph produces the **next** beat, and a beat holds for as
long as its line takes to read — up to ~30 s for a `say`, longer for a title card or a
theme. So a viewer who tuned in a moment after one landed sat in front of a blank set
until the next one, which reads as *"the channel didn't come up — change to it again"*.

`tv.watch` / `tablet_tv.watch` therefore replay `state.lastBeat` to that player alone.
The replay carries **`catchUp: true`**: the client renders it exactly like a live beat
but does **not** re-narrate it (`dispatch.js` skips `v.speak`), because that line's
read-aloud is already part-way through airing to everyone else. Tickers, overlays and
`live_relay` beats are not replayed (a transition or a scroller, not a picture), and
`state.lastBeat` is nulled whenever a channel drops to `wasActive = false` so a dead
channel replays nothing. The persistent score-bug / gameday overlays ride along only
while they're **fresher than 90 s** — a stale bug must never sit over a talk show.
Deadball's league table rides only a game's first Gameday payload, so the catch-up adds
it to the replayed payload (`state.lastStandings`, else the cached table). The kept table
carries its sport, so a hockey game that follows on the same channel isn't sent it.

### `getCurrentMessage()`

Resolves what to emit for the current tick:

- **Playlist channels** — finds the active playlist item by `(elapsed % totalDuration)`. If the item has a VINE graph, calls `tickBroadcastGraph()`. Otherwise uses `getScriptedMessage()` (flat message index by elapsed).
- **News channels** — if the active item has a VINE graph, delegates to `tickBroadcastGraph()`. Otherwise pops one item from the channel's `newsQueue`.
- Sets `state.currentFallbackMessages` from the active item's `fallback_messages` before calling `tickBroadcastGraph()`.
- Deduplication: tracks `lastMsgKey` per channel; skips if the same message key would fire twice.

### Broadcast Duration (`broadcastDuration()`)

Computes how many seconds a broadcast asset occupies in the schedule:

1. `override_duration` wins if set.
2. If `broadcast_graph` is present, walks the graph via `_vineDuration()`: `say`/`ticker` nodes each add one `message_interval`; `wait` nodes add `data.seconds`. If this is > 0, it wins.
3. Fallback: `messages.length × message_interval`.

### `formatMessage()`

| Device type | Format |
|---|---|
| `tv` | raw text |
| `radio` | `[Radio] text` |
| `security_monitor` | `[FEED — Zone Name] HH:MM:SS — text` |
| other | raw text |

Signature is `formatMessage(text, deviceType, zone, style)`. Graphic styles (`svg` / `ascii_art` /
`credits`, the `GRAPHIC_STYLES` set) bypass the device prefix entirely so a `radio`/`security_monitor`
prefix can't corrupt graphic content. Device type is read from the furniture's
`flags.broadcast_device_type` (default `tv`).

---

## VINE Graph Walker

When a playlist item has `broadcastGraph`, `tickBroadcastGraph(channelId, graph, state, nowMs)` runs each tick. The walker maintains a persistent cursor (`graphBlackboard`) between ticks.

### Blackboard reset

When the active playlist item changes (`activeBroadcastId` differs from last tick), the entire blackboard resets:

```js
currentNode = _start
waitUntil = null
npcAnchor = null       // npcAnchorId is also cleared
hostAbsent = false
absentDetectedAt = null
techDiffMode = false
```

When a viewer tunes in mid-slot (`segElapsedSec > 0`), `_seekGraph` fast-forwards the cursor so the
program lands mid-broadcast instead of restarting from the top.

**The seek offset is REAL seconds, and every assembled mode has to convert.** A daily slot is
authored on the in-game clock (`start_time` is seconds since midnight, blocks are hours wide), but an
assembled show is a real-time performance: every hold in it comes from `nodeHoldMs` in real
milliseconds. `_actedSeekSec(graph, segElapsed)` divides the in-game elapsed by `timeScale` and then
wraps it onto **one lap** of the graph (`_graphLapSec`, measured with the walker's own holds — not
`_vineDuration`, which bills a flat interval per line and walks a `node.next` property a normalized
graph no longer has). Every assembled mode goes through it: `weather`, `news`, `talkshow`, `morning`,
`sermon`, `gameshow`. Sports has its own shared clock (`sportsSegElapsedSec`) and film its own
conversion (`filmRunElapsed`).

This used to hand `_seekGraph` raw in-game seconds. Because the seeker wraps implicitly, that ran it
roughly `timeScale` laps too far and dropped viewers at an effectively arbitrary phase — most often
the back third. The symptom was a four-minute breakfast show that played **two lines and then the
credits**, over and over, on an episode nobody had actually missed. The film branch had guarded
against exactly this since it shipped; the assembled modes were walking in the wrong currency.

### NPC presence → camera-idle → tech-diff state machine

**Phase 1 — Normal**: the walker follows the graph normally. When it hits an `npc_anchor` node, it checks whether that NPC is physically present in `state.studioZoneId`. If absent and `studioZoneId` is configured, it sets `bb.hostAbsent = true` and `bb.absentDetectedAt = nowMs`.

**Phase 2 — Show-delay card (until the cast arrives)**: `hostAbsent` now means an **empty
stage** — *no* scheduled cast member is on the studio floor (`_anyCastPresent`), i.e. a show
that cannot start. A partially-absent cast does **not** raise the card: the show goes ahead
short-handed and the missing actor's lines simply never air (see
[Live realism](#live-realism-the-broadcast-is-the-studio)). Once `hostAbsent` is true, the walker short-circuits each tick and returns a clean, centred **`text_card` overlay** (`style: 'overlay'`) that names exactly who's missing — `_absentCastNames(graph, studioZoneId)` scans the graph's `npc_anchor` nodes and lists any not currently in the studio: *"PLEASE STAND BY — Tonight's programme is delayed — `<name(s)>` `has/have` not yet arrived in the studio. We apologise for the inconvenience…"*. This is deliberately **not** the technical-difficulties fallback (which reads as "signal lost") and **not** the old empty-studio camera spam — the viewer is told what's happening. The card holds (`duration: 0`, no auto-dismiss) and is re-emitted on a 5-second slot so late-tuners pick it up. The walker recovers automatically — clearing `hostAbsent` and resuming the graph — the instant `_absentCastNames` comes back empty (every scheduled anchor is back on the studio floor).

**The card is not an unbounded promise.** `bb.absentDetectedAt` starts a `NO_SHOW_GRACE_MS` clock (5 **real** minutes past airtime — the cast were already called 12 real minutes early, so the walk has had well over twice its budget and whatever went wrong is not traffic). When it expires the programme is abandoned and the channel falls to its own stand-in slate: a cast member who is dead, jailed, or standing on the wrong side of a route that doesn't exist used to hold a `duration: 0` card over the channel for the entire slot, with no recovery but somebody physically walking in. Handover takes two ticks by construction — the stand-by overlay must be explicitly cleared before the slate goes up, or the fallback text plays underneath a PLEASE STAND BY the viewer can never dismiss. Recovery is unchanged and still automatic: `_anyCastPresent` clears `hostAbsent`, `techDiffMode` and the timer the moment anyone reaches the floor, so a late cast member still gets their show back.

Technical-difficulties (`bb.techDiffMode`, a rotating line from `state.currentFallbackMessages`, default `'[TECHNICAL DIFFICULTIES] Please stand by.'`) is still reachable, but only for genuine signal failures — an explicit `tech_difficulties` node, a downed studio camera (`camera_cut` with the studio feed off/damaged), or a graph-walk error — never for a merely-late cast member.

### Node types

| Type | Per-tick behaviour |
|---|---|
| `say` | Return `{ text, key, style: 'raw' }`. Skipped (node advanced) when `hostAbsent`. |
| `ticker` | Return `{ text, key, style: 'ticker' }`. Skipped when `hostAbsent`. |
| `music` | Looks up `data.song` against `audio_songs` (via `getSongDefByName` in `plugins/audio/index.js`). If found, returns `{ text, song, key, style: 'music' }` and holds for 8s; if the channel is `live` with a `studioZoneId`, also `sendToZone`s the song there directly. If not found, falls back to `{ text, key, style: 'raw' }` (or is skipped if `text` is also empty). See [Music Cues](#music-cues). |
| `wait` | Set `waitUntil = nowMs + data.seconds * 1000`. Block until elapsed. |
| `npc_anchor` | Set `bb.npcAnchor`. Check NPC presence against `studioZoneId`. Advance. |
| `camera_cut` | Assign a **real** working `media_cameras` unit in the target zone (`_pickCamera`, round-robin per channel) and return `[<Camera N> — label] <zone snapshot>`. No working camera in that zone ⇒ the shot has no source: the studio's own feed falling over is tech-difficulties, a remote feed falling over just kills that cut. See [Live realism](#live-realism-the-broadcast-is-the-studio). |
| `inject_news` | Pull one item from `newsQueue` by category, or emit `fallback_text`. |
| `break` | Drain one item from `newsQueue`; if empty, continue graph. |
| `condition` | Branch `ifTrue` / `ifFalse` synchronously. |
| `loop` | Jump to connected target or back to `_start`. |
| `random` | Pick a branch weighted by `branch.weight`. |
| `set_flag` | Call `setFlag(flag, value)`. Advance immediately. |
| `title_card` | Fetch graphic from `graphicsCache` by `graphic_id`. Return `{ text: content, style: 'svg' \| 'ascii_art' }` based on `graphic.type`. If the node carries a `theme` (an `audio_songs`/`audio_samples` name), the theme starts the moment the card appears and the card **holds for the theme's one-pass length** (`_themeDurationMs` → `nodeHoldMs`), so no spoken line drops until the intro ends (title-card / theme sync). The resolved def rides the result (`song`/`sample`) for `broadcastTick` to play. |
| `overlay` | Push `{ type: 'tv_overlay', overlay: { overlayType, text, subtext, duration } }` to TV watchers, and the same payload as `deck_overlay` to media-deck preview watchers so on-screen graphics mirror to the deck (music is not mirrored). |
| `show_overlay` / `clear_overlay` | Explicitly raise / clear a persistent overlay (score bug, standings). |
| `npc_action` | Emote-style host action line. |
| `credits` | Return `{ text, style: 'credits' }` — the client renders a scrolling crawl. |
| `tech_difficulties` | Force the technical-difficulties card. |
| `event` | Fire a script event from the graph. |

Guards against cycles: max 50 hops per tick before early exit.

---

## Live Realism — the broadcast IS the studio

For an **acted-live** graph (`liveActed` — a `live` channel or any `_requireHost` graph), the
broadcast is a literal readout of what is physically happening on the studio floor. The graph is
a *shooting plan*, not a guarantee of what airs. Four rules, all in `tickBroadcastGraph`:

**1. Cameras are objects, not instructions.** `zoneCameras: Map<zoneId, [{id, direction, label}]>`
holds the **working** (`is_powered && !is_damaged`) `media_cameras` rows per zone, rebuilt beside
`cameraZoneStatus` in `loadChannelRuntimes`. A `camera_cut` is executed by a specific unit picked
round-robin (`_pickCamera`, `state._camSeq`), and the cut is **acted out where it happens**: the
studio sees *"Camera 3 swings around and takes the couch; its tally light blinks red,"* and a
remote zone being cut to sees its own lens pivot. On air the shot is labelled with the real unit.
A live channel whose studio has **no** working camera has no picture at all — a per-tick blackout
gate raises tech-difficulties (`bb.cameraBlackout`) and lifts it by itself when a unit comes back.

**2. Room authority — a line belongs to whoever is standing there.** `npc_anchor` records
`bb.anchorPresent`. If that actor has walked off set, their `say`/`npc_action` beats are **dropped,
not deferred** — dead air, and the show moves on. Only a completely empty stage falls back to the
stand-by card.

**3. Every line is attempted live; the actor's condition decides what lands.** `_actorImpairment(npcId)`
reads the performer's real state — the dose on their AI blackboard (`npc._ai.dose` from
[`plugins/npc-drugs`](../plugins/npc-drugs/README.md)), their comedown, and any `npc.intoxication`
— and returns a **level** *and* a **state**. `_garbleLine` degrades the delivery in the Paul Masson
register: repeated words, fumbled clause starts, softened consonants, unfilled pauses, and past
~0.55 the line doesn't survive to its own full stop (*"…I can't read this. Who wrote this?"*). An
`out`-cold actor can't perform at all: the studio sees them fold (`_collapseLine`), and the air gets
nothing. Above the floor the mangling is **never** a silent no-op.

⚠ **The broadcast plugin never knows which drug anyone took, and that is the design.** npc-drugs
already classifies every substance down to a handful of states, so delivery is written against the
**state** and never against a drug name. Each one is a row in `_DELIVERY` — `drunk`, `loose`,
`wired`, `paranoid`, `mellow`, `tripping`, `dissociated`, `belligerent`, `comedown`, `lucid`,
`flee` — carrying four transform weights (`slur`, `stall`, `trip`, `derail`, plus `drift`) and its
own pools of fumbles, off-script asides and collapses. The weights are what make two actors at the
**same level** still sound like they are on different things: a wired anchor talks over himself and
`slur` is deliberately **0**, a loose one slurs everything and keeps losing the end of the sentence.
`lucid` is inert by design and returns the line verbatim — a state, not an impairment.

The payoff is that **an anchor's habit is pure content**: set `flags.drug_habit` to any drug in the
catalogue (or `flags.booze_habit` to a drink, or the show-timed `flags.preshow_habit` /
`flags.preshow_drink`) and their airtime changes to match, with nothing in the plugin edited. A drug
added tomorrow airs in a voice written before it existed. Adding a *state* is a row; giving one NPC
their **own words** for a state is authoring —

```json
"delivery_lines": {
  "drunk": { "offscript": ["...Marguerite. Marguerite, are you watching this."] },
  "any":   { "fumbles":   ["— hah —"] }
}
```

on the NPC's `flags`, keyed by state with `any` as the catch-all. Authored lines **replace** that
state's pool rather than joining it (a host given four of their own drunk asides should be heard
saying those four, not those four diluted by the house set); any pool left unauthored still falls
through to the state's. Regress asserts every dose state has a row, that all three pools are
non-empty on each, that a stimulant never slurs while drink does, and that an authored pool shuts
the house pool out.

**3b. Losing the thread.** The garbler works one line at a time and knows nothing about what is
being said, so the worst it can do is mangle a sentence and cut to a one-line aside. A **tangent**
is the other failure, and the one people actually remember from live television: the running order
is abandoned for a *run* of lines, and somebody has to fetch him back. Lives in
[`plugins/broadcast/tangents.js`](../plugins/broadcast/tangents.js) — a pure module, no engine
imports, so regress drives it with object literals.

Rolled at a `say` node **after** the line airs (a digression from nothing is just a monologue),
gated on `imp.level >= 0.45` and scaled by it, on a ~100s cooldown, and drained one beat per tick
**before** the graph is read. `bb.currentNode` is never touched, so the running order simply waits
and **every acted programme ever written gets tangents with no change to its graph**. It aborts if
the host walks off set or goes `out`.

Three rules:

- **A tangent is a RUN, and stays one.** The pools hold whole runs and one is picked entire. A flat
  pool of single lines shuffled together is how you get a man who mentions his divorce, then a
  coupon, then his divorce again, which reads as a bug rather than as a digression.
- **It is keyed to what they are ON** — the same `_DELIVERY` state names, so a stimulant tangent is
  a man with a plan talking too fast, a cannabis one wanders and is happy about it, and a deliriant
  one is about who is in the room. ⚠ **Regress fails the build if a `_DELIVERY` state has no
  tangent voice** (`lucid` and `flee` exempt: one is sharper than sober, the other never reaches a
  line). Without that gate a new state degrades lines and can never wander, which reads as the
  feature being broken on that drug rather than as an authoring gap.
- **The co-host's lines are the CO-HOST's.** The wrangle is dialogue: spoken by a named second
  person actually standing on the floor (the graph's own cast, minus the anchor, minus anyone who
  has left), garbled by their **own** impairment, and authored on them. It lands *inside* the run,
  because a producer who waits politely for the end of the digression is not wrangling anybody, and
  the last beat is always theirs and always a return to the running order. With nobody else on the
  floor there is **no wrangle at all** and the run dies of its own accord, which is the correct and
  much bleaker version of the same scene.

⚠ **A tangent beat is garbled with `noDerail`.** A line that is already off script cannot be
derailed off it: cutting a beat short to append *"...I can't read this. Who wrote this?"* throws
away the authored line — the entire point of the tangent — and on a four-beat run you hear the same
generic aside three times. Slur and stall still apply; he is no less drunk for having gone off book.

Authoring, on the NPC's `flags`, mirroring `delivery_lines` exactly (authored **replaces** the
house pool for that state; `any` is the catch-all, consulted only when the state itself is
unauthored, so one bespoke drunk run doesn't silently disable the character on everything else):

```json
"tangents": {
  "loose": [["...and that's another thing.", "Barb took the good pans.", "She had a LIST."]]
},
"wrangle_lines": {
  "early":   ["Neil. Neil. We talked about this."],
  "late":    ["I am cutting your mic. I am going to do it."],
  "recover": ["Top ten. You were on the top ten. Go."]
}
```

A run may also declare **what it is about** — `{ "lines": [...], "topic": "divorce" }`, with a bare
array meaning the same thing untagged — and the co-host answers the topic:

```json
"wrangle_lines": {
  "divorce": { "late": ["This is the pans again. Every week it's the pans."] },
  "late":    ["...the register default, for a tangent about anything else"]
}
```

Falling through topic → register → `any` → house, so a topic nobody wrote for is an ordinary
tangent rather than a silent one. ⚠ **A run declares its topic; it never supplies the**
**interruption.** The shortcut is to let the host's run carry the co-host's lines, and it is wrong
for the reason the wrangle half exists at all: those words belong to a second person standing on
the floor. Without the topic seam a producer with one good specific line reads it at random over
every tangent — *"nobody is watching this for your divorce"* landing on a bit about coffee, which
is worse than the generic line it displaced.

⚠ **The house pools name nobody** — they are read by whoever happens to be on the floor of whichever
show, so a default that says "Neil" is one character's dialogue wearing a generic pool's clothes.
Regress asserts it.

⚠ **The floor must sit at or below the lowest tangent-capable `_DELIVERY` level.** It shipped at
0.45, which is *above* `wired` (0.4) and `comedown` (0.35) — so a stimulant host had a tangent voice
written for him and could never once reach it, and nothing errors: the man simply never wanders.
It is 0.35, and regress asserts every state with a pool can clear it.

Shipped authored, two hosts and two very different failures. **Neil Mcmanistan** loses the thread
downhill — eight `loose` runs (the pans, the price match, the men watching alone, Singh Hortons, the
basement payphone, the Hulkster, the one he refuses to say, the conspiracy board), plus two
`paranoid` and two `comedown` for the states a spiking or a wearing-off can put him in, with
**Captain Nguyen** answering across all three registers and seven topics. **John Akerson** is not
lost, he is *launched*: seven `wired` runs (the network's notes, keeping the cameras up all night,
nineteen years of Graham, the ratings caveat, the Machine's eleven seconds, the chair that makes
people lie, and the quiet of the penthouse at four in the morning) and two `comedown` runs for the
lace coming down — the on-air half of the arc whose other half is `ai.crashSleepy` walking him home
to fold onto the bed mid-sentence. **Graham Mercer** answers him in the register the Tonight Show
already gave him: he never panics, he *notes*, and he would like it timestamped.

`TANGENT_DUMP=1 node tests/regress.js` prints one tangent per state as it would go to air, garbled
at that state's own level. The pools are comedy and assembling is not the same as reading well.

**3c. A billing is not a name.** `@billing <npc_id> <NAME>` in a `.bsm` `::actors` block gives an
actor an **on-air stage name**: the aired line reads `PRODUCER says, "…"` while the NPC row stays
`Phil McCracken` everywhere else in the world. It rides on the `npc_anchor` node as `display`, which
is why nothing else had to learn about it — one `||` at each of the two anchor sites. It also
registers the script label, since a man billed as PRODUCER is always written `PRODUCER:` anyway.

⚠ **Do not derive this from `@alias`.** That was the first attempt and it is wrong in a way that is
invisible until it airs: an alias is *typing shorthand* (`@alias npc_neil_mcmanistan NEIL` exists so
the author can write `NEIL:`), so treating every alias as a stage name puts "NEIL says" and "LAWYER
says" on screen for two men with perfectly good names. A billing is the opposite — a deliberate
refusal to use the name — and before it existed the only way to get one was to *name the NPC*
"PRODUCER", which then follows him into room descriptions, examine, SIFT and his own front door.

The 3-D stage has to know the billing too. A line reaches it as `THE CONTROL VOICE says, "…"`, and until
2026-11-13 the stage knew him only as Leland Vey, so it seated a stranger under the billing to say every
line while Vey sat silent at the console. `stageFor` sends each person's `billed` name from the airing
graph (`_anchorDisplayFor`), and the sequence player seats a billed line on that person and gives their
lower third the billing.

**3d. Two people on the floor, and only one of them is helping.** `_tangentCohosts` returns *every*
present cast member, and `buildTangent` picks the wrangler **from the run's topic**: whoever has a
topical answer, then whoever has any authored voice, then anyone. This is not an optimisation — with
a producer *and* a mate on a barstool in the same room, picking the first present body makes the
sober one and the enabler interchangeable, which is the entire distinction between those two
characters. On *You're Not Gonna Believe This Shit* that means the producer takes the divorce, the
coupon and the Hulkster; Captain Nguyen takes the magic root, because it is his root.

**4. The audience seam.** The studio-floor relay (`zone.broadcast` → `server/index.js:134`) puts
**untagged** room events out on air whenever the channel is acting a show there and the room has a
working camera — so a player can walk into shot, heckle the host, or break something and the city
sees it. It reaches zone-tuned sets, deck previews, and tablet tuners alike. The show's own
performance is exempt: every line the acting layer puts in the room goes through `_stageLine`,
which tags it `_fromBroadcast` so the relay can't pick the performance back up and re-air it.

## On Location

A programme is normally made in the room its channel owns, and until now that was not a default so
much as an assumption: thirty reads of `state.studioZoneId` inside the runner, each one quietly
asserting that a channel has ONE room. **A show shot on location is the same programme in a
different room**, so it is one substitution rather than a second staging path —

```
const stageZoneId = graph._locationZone || state.studioZoneId;
```

Everything downstream follows for free, because everything downstream was already reading that
field: which cameras can execute a shot, the presence gate, the stand-by card, the lines the acting
layer puts into a room, the tangent co-host lookup, and the camera-blackout check. **Null means the
channel studio**, so nothing that already worked has to learn the concept exists.

Declared in the script (`@location <zone_id>`), carried on `media_broadcasts.location_zone_id`, and
stamped onto the stored graph **once at load** rather than threaded through ten tick call sites —
the stage is a property of the programme, not of the tick.

**The call sheet says where, not just when.** `getNpcStudioZone` now prefers the slot's own
`locationZoneId`. ⚠ Without this the cast dutifully walk to the studio while the show is being staged
across town, the presence gate finds an empty room, and the channel tells viewers that nobody turned
up to a programme that is currently happening.

### The kit

Three pieces, each of which is a physical object in a room rather than a property of the show:

- **Camera droids** (`flags.camera_droid`) — NPCs that ARE a working camera in whatever room they
  are standing in. The entire integration is `_camerasIn(zoneId)`, which unions the bolted-down
  `media_cameras` rows with any droid present; the shot picker, the blackout gate and the
  surveillance relay all inherit walking cameras without one of them being told such a thing exists.
  They are dispatched by being on the programme's `npc_staff` — the same machinery that walks a human
  anchor to work — so **nothing in the broadcast plugin dispatches anything**. A droid that is downed,
  jammed, or simply goes home takes the picture with it, which is what makes a location shoot
  something you have to STAFF.
- **The portable mediadeck** (`flags.portable_mediadeck`, furniture) — the case with the aerial.
  The test is `_feedDeckLive(zoneId, channelId)`, shared with a ground's OB deck (`flags.ob_deck`,
  see the daily slate under Sports): a feed deck in the room, bound to the channel, switched on,
  its room not blacked out. A
  studio is wired and needs none; a church basement is wired to nothing, so a stage that is not the
  channel's own studio needs a deck in the room or the signal never reaches the gallery. It is
  furniture deliberately: it can be switched off, carried out, stolen, or left behind. That failure
  resolves through the tech-difficulties path that already exists for a studio with dark cameras,
  because from the couch it is the same event and should not need a second explanation.
  **It is a transmitter, not only a relay.** `channelTransmitterLive` asked about the wired deck
  alone, so a crew filming in a basement with a working case went off air the moment the gallery
  lost power — the one situation the kit exists for. A portable bound to the channel
  (`uplink_channel`, or plain `channel_id`) now answers for it too. The binding is the whole gate:
  a case in somebody else's basement keeps nobody on air. It is deliberately not narrowed to "the
  room the current programme is staged in", because this runs before the tick has resolved which
  programme that is.
  **`uplink` is the switch.** `deck_off` was read by the transmission check and written by nothing
  but the regress suite, so the case was documented as switch-off-able and wasn't. `uplink` reports;
  `uplink on` / `uplink off` flips it. Not owner-gated, unlike `load`/`eject`/`pirate` — those answer
  to a station's control interface, and this is a flight case standing open on a church floor.
  ⚠ **Both power tests here were dead until 2026-08-31.** `_portableDeckLive` tested
  `furniture.is_powered`, a column that exists on `media_cameras` and `security_devices` and not on
  `furniture` — so it was `undefined !== 0`, true on every furniture object ever. One layer up,
  `channelTransmitterLive` tested `getZone(zoneId).powerStatus`, which is never written onto a world
  zone object (zone power lives only in the environment's own map). A channel counted as
  transmitting because a deck ROW existed. Both now ask `getZonePowerStatus`, and only an explicit
  `offline` kills a feed — an unmodelled room reads `unpowered` and still works, or every interior
  nobody wired would silently take a channel down.
- **Camcorders** — ordinary `media_cameras` rows flagged `portable` + `paired_deck`, which is what
  makes them work everywhere a studio camera works with nothing taught about them.

First location: **St Garneau's basement kitchen** (`zone_stgarneau_basement`), where *Cooking Shit
With Neil McManistan* is shot on a priest's WiFi.

### Transmission is not presence

Two questions that used to share one gate. `skipPresence` says **do not ask whether the cast are
standing there** — right for a scheduled programme, since a daily slot is a promise the station has
already made and a viewer should not get a stand-by card because an actor is four tiles from the
door. It was also switching off a question with nothing to do with the cast: **is there a camera in
this room, and does its picture reach the gallery?** A show can be perfectly staffed and still be
going out to nobody because somebody carried the deck up the stairs.

So the transmission check now applies to every **acted** programme, scheduled or not. It wants a
working camera in the room (a bolted-down unit, a camcorder, or a droid that walked there) and —
anywhere that is not the channel's own wired studio — a `portable_mediadeck` to get the signal home.
Either missing raises tech difficulties and reads as one; both heal by themselves the moment the
missing piece comes back. **That is what makes the kit a dependency somebody can interfere with
rather than set dressing standing in a basement.**

⚠ **`channel_type` decides whether a show is PERFORMED or merely printed — unless the programme
says otherwise.** On a `playlist` channel `liveActed` is false, the staffing self-heal strips
`npc_staff` to `{}`, and the programme plays as text with nobody in a room. That is still the
default, and it is the first thing to check when a live-authored show is not behaving like one.

**`media_broadcasts.acted` (BSM `@acted`) is the per-programme override**, and it exists because
being performed is a fact about the PRODUCTION, not about the channel that happens to carry it.
KSAB is a `playlist` channel with 28 slots; making one show performed by flipping the channel to
`live` would presence-gate six films and two ball games on a cast that does not exist. The flag
does both halves — `staffsNpcs` (the cast commute to the stage) and `_requireHost` (the airing is
gated on them arriving) — because a show staffed but not acted is the worst of both: the crew
genuinely walk across town and then the programme prints itself anyway. That was the live state of
*Cooking Shit With Neil McManistan* until `acted` existed.

⚠ **It is authored, never derived from "has `npc_anchor` nodes".** A recorded drama names its cast
that way too — *Chrome & Circumstance* and *Neighbors from 14B* both do — and presence-gating a
recording takes it off the air whenever its actors are asleep. Thirteen scripted broadcasts carry
real `npc_` anchors; two of them are performances.

⚠ **A crew member who works in more than one building must not carry a fixed `work_zone_id`.**
`GO_TO_WORK` resolves `params → work_zone_id → studio_zone_id → getNpcStudioZone`, so a pinned zone
**wins over the call sheet**: the producer walks to the studio on the day the show is in a church,
and his lines come out of an empty room.

⚠ **The staffing pass used to inflict this pin itself.** Its write was
`work_zone_id = COALESCE(work_zone_id, $stage)`, so the first reconcile of a two-show NPC wrote one
stage into a null column and every pass after it preserved that value permanently. Neil McManistan
and Phil McCracken both ended up with `work_zone_id = zone_stgarneau_basement` in production while
their content files correctly carried null. The pass now counts the distinct stages each staffed
NPC is called to and **nulls `work_zone_id` for anyone with more than one**, so the per-slot lookup
answers. A single-stage NPC keeps the pin — that is what lets an ordinary resident anchor commute
without a call-sheet lookup, and it leaves vendors with an authored work zone untouched. The same applies to field units, and doubly — a camera the
studio sends out is defined by being sendable, so a droid with a pinned work zone can only ever
serve one location for the rest of its life. Null on both, and the per-slot lookup answers. Note
broadcast staffing runs off the **playlist** (`npc_staff` + the slot's day mask + the call lead),
never off `vendor_schedule`, so a shift window wider than the show is a contradiction nothing reads.

### A camera direction is an order

A bolted-down camera can only shoot the room it is screwed to, so a cut to a zone with no unit in it
has always simply had no source. That is still true of fixed units and it is the right answer for
them. **A droid is different, and this is the whole reason it is an NPC rather than a row:** it is
the physical manifestation of the direction. `CAM 3 FOLLOW to the pantry door` is not a rendering
instruction, it is a machine being told to go to the pantry, so it goes, the room it leaves sees it
leave, the room it enters sees it arrive, and the shot happens because there is now something there
to take it. It then performs the shot it was given: the script says `SNAP_TIGHT` and the thing in
the room snaps tight.

The unit named in the label is taken first — a script that numbers its cameras is describing a crew
and should get the crew it describes.

⚠ **Bounded by hops, not by reachability.** The first cut of this asked only "is there a path", and
the world is connected: a direction to a room across the city is technically followable, and a unit
sets off on a twenty-minute walk to the Ascendant shrine in the middle of the programme. A camera
direction moves a camera around a **location**; `MAX_DISPATCH_HOPS` is what keeps it there, and
anything further is a direction nobody could execute and gets the dark-camera answer. This is also
worth knowing when writing regress: off shift the crew sit at the studio, so a dispatch test has to
put them on location first or it is only testing the cap.

### Waiting for somebody who is not coming

A cast member fails to turn up, the viewer gets a stand-by card, and that is the *station's* answer.
It was never anybody's: the people who did turn up stood on the floor in total silence. `flags.absent_lines`
gives them their own, aimed at the specific person who is missing (`{missing}` is the name or names),
and it plays on the studio floor only — nothing is on air, that being the entire problem.

⚠ **Edge-triggered, one voice per absence.** Level-triggered, it is a man saying the same exasperated
line every four seconds for the length of a stand-by card, which turns a character beat into a fault.
`bb.absentSpoke` clears wherever the absence does, so a second no-show later in the same programme
gets its own reaction.

Six authored, and deliberately not interchangeable — regress fails if any two of them share a line.
Neil takes it personally inside four seconds; Phil does not get angry, he documents; Nguyen's
afternoon has just improved; Father Jerome is the only one who is not inconvenienced but *worried*;
Graham announces it, for the record, as he has announced everything for nineteen years; and John
cannot help doing a bit about it, and the bit is thinner than usual.

### The keyholder's pre-show act

A location shoot happens in **somebody else's building**, and the person whose building it is has
their own relationship with it being filmed in. `flags.preshow_act` on an NPC is the seam for that:
authored beats that play when a programme staged in the zone they keep enters its **call window**,
and a second set once it is off the air again.

```json
"preshow_act": {
  "stage":  "zone_stgarneau_basement",
  "zone":   "zone_district_925_912",
  "before": ["…the crew are unloading and he does the thing…"],
  "after":  ["…and undoes it…"]
}
```

Three decisions:

- **It is the CALL WINDOW, not airtime.** The act belongs to the run-up: the crew are unloading,
  nothing is live, and whatever is being said by doing it is being said to nobody. It reuses
  `_staffCallLeadGameSec` — the same lead the cast themselves are walked in on — so retuning the
  station's call time moves this with it instead of letting it drift.
- ⚠ **`zone` is authored separately from `stage`, because the two are rarely the same room.** The
  shoot is in a basement; the thing being done is over the front door. One field for both puts a man
  unscrewing an outdoor plaque inside a basement kitchen, which is exactly what the first cut did.
- **Edge-triggered, RAM-only.** It fires on the transition into the window and on the transition
  out, never for as long as the condition holds — the level-triggered version reads as a man
  unscrewing the same four screws every forty seconds for two hours.

First use: **Father Jerome and the plaque.** The church's own name is cut into the lintel and an
Architect compliance plaque is fitted across the lower line, covering it exactly. When the crew
arrive he takes it down; when the show is over he puts it back. ⚠ **Nothing anywhere says why,
including him** — asked directly he gives a true and completely unresponsive answer about a loose
fixing in a hundred-and-forty-year-old lintel, and the only tell is physical: four screw holes gone
oval, and a rectangle of sandstone at the plaque's edges a shade cleaner than the wall around it.
Regress fails the build if the words *protest*, *defiance*, *resist* or *statement* ever reach that
content, on the same principle as the Scarletwastes trophy road: the moment anything names it, it
stops working.


## Music Cues

The `MUSIC <song>` ... `MUSIC_END` block in a `.bsm` script (or a `music` card in the dev panel canvas editor / VINE graph) plays a real synthesized song from the [procedural audio system](#audio-system-cross-reference) rather than just printing text.

- `song` is matched against `audio_songs.name` (case-sensitive) via `getSongDefByName()`, exported from `plugins/audio/index.js`.
- **Found**: the resolved song def (with `_instrumentsById` attached) is sent as `{ type: 'audio_music', def }` to every player currently watching that channel's TV. If the channel is `live` and has a `studioZoneId`, the same song is also sent to everyone physically in the studio zone via `sendToZone`, independent of who's watching a TV. The node holds for **8 seconds** of airtime (`nodeHoldMs`; `_vineDuration` bills music at 8s too) before the graph advances — independent of the song's authored length (instruments and songs are content/audio_instruments and content/audio_songs files). Any `text` on the node is still shown as a normal broadcast line alongside the song.
- **Not found**: no audio plays. If `text` is set, it's shown exactly like a `say` node (`style: 'raw'`) and the node holds for 5 seconds. If `text` is empty too, the node is skipped with no delay.

### Audio System Cross-Reference

Music/SFX/ambience playback is owned by `plugins/audio/index.js` + `client/shared/audio-engine.js` — a Web Audio synthesis engine that also plays recordings (`audio_samples` and the field recordings). Songs are tracker-style `audio_songs.channels` step data, not audio files. This is wholly separate from the text-based ambient "Sound" system (`server/engine/sounds.js`) — never merge the two. See the `audio_instruments` / `audio_songs` / `audio_sfx` / `audio_ambient` / `audio_event_routes` tables in `server/models/schema.js` for the full schema, and `client/game/js/panels/musicplayer.js` for the player-facing music player UI (typing `music` in-game).

---

## Dynamic News

World events feed channels whose `news_categories` includes the event category:

```js
on('player.death', …) → enqueueNews('murder',     'Breaking: X was found dead in Y.', 'normal')
on('flag.set', …)     → enqueueNews('martial_law', 'EMERGENCY ALERT: …',               'critical')
```

`enqueueNews(category, text, priority, ts)` appends to each matching channel's `newsQueue`. Critical items are prepended. News channels drain one item per tick from the queue; when empty, the idle broadcast plays.

---

## Live-Assembled Shows (`weather` / `sports` / `news` / `talkshow` / `morning` / `gameshow`)

Six `playback_mode`s store a **line library** (`::lines` pools) instead of a baked graph, and assemble a fresh VINE graph on each airing rather than replaying stored content. They're authored as `.bsm` files (`@type weather|sports|news|talkshow|morning|gameshow`) — see [docs/bsm-format.md](bsm-format.md) — and stored in dedicated JSONB columns (`weather_pools` / `sports_pools` / `news_pools` / `talkshow_pools` / `morning_pools` / `gameshow_pools`). `getCurrentMessage` routes each `playback_mode` to its `assemble*Graph()` builder (cached per refresh bucket), then feeds the result to the same `tickBroadcastGraph` walker as any other graph.

There is **no show-type registry** — a type is a `playback_mode` string branched on in ~9 places (`scanChannelDay`, `broadcastDuration`, the `loadChannelRuntimes` SELECT + item mapping, the `npcStaff` exemption, both `getCurrentMessage` branches, `_scriptedTokens`, the walker switch, `recalculateNpcSchedules`). Adding a type means touching each; mirror the nearest existing one.

- **`weather`** reads the live 7-day forecast; **`sports`** simulates a fresh game; **`news`** pulls from the news generator, which assembles **live → wire → tabloid**: live event-sourced stories, then date-seeded canonical-lore "wire" stories (the Long Watch framed as terrorists, the Ascendants as establishment, the Architect as "the Machine"; fixed outlet bylines like Coldwater Sentinel / Basin Civic Wire), padded with tabloid filler. Their announcers/anchors are **name strings** — no NPC is spawned.
- **Weather graphics.** Every line of a weather report carries a `graphic` with `overlayType: 'weather'` (`wxCards` in [plugins/broadcast/index.js](../plugins/broadcast/index.js)), and the TV draws it in the full-screen graphics host, leaving the bottom third to the line (`_applyWeather` in [tv.js](../client/game/js/panels/tv.js)). Four kinds: `today` (the sky, temperature, feels-like, wind, humidity, precip) on the intro and the today lines, `radar` on today's sky line and the outro, `week` (seven days, `hl` picking out the one being read) through the forecast, and `warn` on a warning line, named for its channel (acid, ion, blizzard, storm, cold, heat, wind). The radar is the only card filled as it airs (`wxGraphicOnAir`): it samples `getPrecipAtGrid` over the studio's region, or the biggest region when the studio has no tile, about 1,200 cells a frame, and sends a land mask built once per region from `world.zones`. Sync and query-free. The news show's weather desk uses the same cards. On the `textgames` rung each card is drawn in characters.
- **The news type has a weather desk.** A `news` script that authors `wx.*` pools gets a weather segment between the rundown and the kicker, read by `@meteorologist`, off the SAME live 7-day forecast `weather` reads. It uses the weather type's own pool suffixes (`wx.sky.*`/`wx.warn.*`/`wx.trend.*`) so a hero event — acid rain, ion storm — is named as itself rather than as the ordinary weather underneath it. It reports today and the first severe day ahead, not the whole week: the week belongs to DOOMCAST. A file with no `wx.*` pools airs no segment at all.
- **Title-card / theme sync**: when a `news`/`talkshow`/`morning`/`sports` script declares both `@titlecard` and `@theme`, the assembler folds the theme onto the `title_card` node (`{ type: 'title_card', theme }`) instead of emitting a separate `music` node after it. The intro song then starts as the card appears and the card holds for the theme's length, so the first anchor/cold-open line doesn't step on the intro. With a theme but no title card, it still plays as a standalone `music` node. **A card's theme plays once**: the walker's result carries `songOnce`, the `audio_music` message carries `once`, and the client plays the song through a single time (`playMusic(def, { once: true })`). Before 2026-10-18 it looped like any song, so every theme went round and round under the anchor until the set was switched off. A `music` node still loops.
- **`sports`** is keyed to an absolute airing time-window so a re-simmed same-slot game produces the same `gameId`. While a game airs, the plugin **emits a `sports.game` event every 60s** with payload `{ channelId, gameId, sport, away, home, awayScore, homeScore, winner, endsAtMs }` — consumed by the **sportsbet**, **sportsleague**, and **gossip** plugins (they read `winner`; there is no `result` field). Score-bug and standings overlays ride `tv_overlay`; a postseason takeover pulls standings back through the `sportsleague.getStandings`/`getSeason` actions. **Each channel simulates its own game** and the `gameId` is keyed to the broadcast as well as the slot — with two sports sharing a channel, one result broadcast to every channel would settle a hockey wager against a ballgame's score. See [Sports — two codes, one pipeline](#sports--two-codes-one-pipeline).
- **`morning`** is the talk show's daytime cousin — also **acted live**, by two resident host NPCs on the studio couch, but its variable is the WORLD rather than a guest: every segment reads something live (the clock, the forecast, `news.getStories`, the `martial_law`/`nuclear_event` flags, the power map), and the ticker is assembled from those facts rather than authored. Every pool is a `host >> cohost` exchange pair, so the couch's back-and-forth survives the shuffle. Airtime is just its daily playlist slot — no separate gate. The middle of the show is a **shuffled, weighted running order** of five segments (the hotplate, the mailbag, a sports desk off the live league tables, an `audience` beat that names the real viewer count via the `{watching}` runtime token, and a plug for the channel's own evening), each of which drops out cleanly when its live source is empty — so two mornings differ in shape, not just in wording. Only the run-in and the sign-off are fixed. See [Morning Shows](bsm-format.md#morning-shows-type-morning).
- **`gameshow`** is the only broadcast type a **player can be inside**. Its variable is its **`@subject`** — what the show asks about, which owns the material, the round plan, the parsing and the scoring while [gameshow.js](../plugins/broadcast/gameshow.js) owns everything a game show has regardless (cast, guess window, purse, cooldown, relay). Two ship, both **zero-query by contract** because an episode is assembled on the broadcast tick for every set in the city. **`retail`** (The Last Lot) asks what something is worth, dealt from `items.value` via the boot-loaded item cache, so every item added later becomes a prize with no authoring: four rounds — over-or-under, closest-without-going-over, order-three-lots, and a ±20% Showcase. **`basin`** (Jackpot Protocol) asks what you know about the city, dealt from the district registry and the orders' own creeds: four multiple-choice rounds on a widening field, answered with a letter. Both go through the single `guess` verb, and an absent or unknown `@subject` resolves to `retail` — which is what every game show was before subjects existed. Subjects live in [plugins/broadcast/gameshow-subjects.js](../plugins/broadcast/gameshow-subjects.js). **Anyone standing in the channel's `studio_zone_id` when a round opens is a contestant**, and the existing studio relay televises their spoken answer citywide; with nobody there the contestants are name-only strings and the show plays out identically. Round control is a pair of *instantaneous* side-effect nodes (`gameshow_round` / `gameshow_reveal`) — **the guess window is the host's patter between them**, not a timer — and the outcome reaches air through the `{winner}`/`{verdict}`/`{guesses}` tokens rather than by graph branching (the `FLAG_SET` broadcast condition is a stub that always returns `false`). Wins pay credits gated by a 6-hour `player_flags.gameshow_win_cooldown`; the Showcase also grants the actual lot. Lives in the sibling module [plugins/broadcast/gameshow.js](../plugins/broadcast/gameshow.js). See [Game Shows](bsm-format.md#game-shows-type-gameshow).
- **`sermon`** is the news type’s Sunday cousin: the SAME live news feed, read as scripture instead of reported. Dynamic but **not acted** — celebrants are display names, so nothing spawns and it never presence-gates. Variety comes from three axes rolled per service (which celebrant reads, a random interpretive LENS per reading, and which optional beats happen at all), which is why twelve services off identical headlines come out twelve distinct. Re-rolls per in-game DAY, not per news bucket — a 15-minute liturgy re-rolling mid-service would cut itself off. Weekly via `@airday`, which rides the playlist’s existing 7-bit day mask. See [Sermons](bsm-format.md#sermons-type-sermon).
- **`film`** is the exception to this whole section: it is **linear**, not assembled. A feature stores an ordinary baked `broadcast_graph` like a `scripted` broadcast, and `film_meta` holds only what a chain cannot — pre-roll card copy, the display-name cast, and the `airSlots` screening block. It spawns no NPCs and never presence-gates (a film is a *recording*, so its `SPEAKER:` lines compile to pre-rendered `verbatim` says with no anchor). The one thing it needs from the runner is a **real-time seek**: daily slots elapse on the in-game clock but a picture is authored in real minutes, so the film branch divides `segElapsed` by `timeScale` before seeking — which is what lets a late viewer join the reel already running instead of restarting it. See [Films](bsm-format.md#films-type-film).
  - **A film can carry its whole picture** (as built, `reelFor` in [sequences.js](../plugins/broadcast/sequences.js)). A sequence with `airs` set to the broadcast and `reel: true` is every shot of it, on as many sets as it likes, and the TV's 3D button plays that instead of improvising. `reelGraph` ([film-reel.js](../client/shared/film-reel.js)) puts a cue in front of each beat's line in the script's graph and drops the directions the reel already holds.
  - **The tick is once a second and a cut can't wait for one**, so a cue goes out up to a second early with how long until it's due (`wait`). The TV plays silent shots on by itself, holds before a spoken one until its cue, and holds the first shot after a card the same way (`gate`), whose time then runs from when the cue went. A song takes no tick of its own: it goes out with the beat it starts under.
  - **`tv_stage` sends the film once.** A set asks with `have`, the revision it holds, and gets only where the film has got to.
- **`talkshow`** is the odd one out: it's **acted live by real cast NPCs**. A resident host + sidekick commute in on schedule, and ONE reusable guest NPC is renamed to a new persona each in-game day, appears in a random unobserved zone, walks across the map to the studio, performs, and vanishes backstage afterward (engine AI actions `TALKSHOW_APPEAR`/`TALKSHOW_HIDE`, plus `talkshowHeartbeat` for the nightly rename). The assembled graph sets `_requireHost`, so it presence-gates on any channel — no cast on-stage ⇒ camera-idle → technical difficulties. **`_requireHost` is not enough on its own, and the reason is worth carrying to any acted show:** it only fires when the studio is *empty*, so a segment built around ONE absent actor — while the rest of the cast works — degrades silently instead. The say-node room-authority rule drops that actor's lines without a trace, and what airs is a host interviewing furniture. A talk show therefore does two more things: the guest gets a **call time** (staffed a slot before airtime, since it's the only one with a journey to make), and the interview sits behind a **chair gate** — an `NPC_IN_STUDIO` condition evaluated at air time, with an authored `guest_noshow` cover on the other branch. See [the chair gate](bsm-format.md#the-chair-gate) and [Talk-Show Broadcasts](bsm-format.md#talk-show-broadcasts-type-talkshow).

  There are **two** such gates, and the split between them is the design: a missing GUEST is a segment, a missing HOST is not a show. The **host gate** sits right after the announcer's introduction and branches the entire episode. Its false branch is short, solo and terminal — a few `host_absent` lines, the announcer's own `host_absent_signoff`, and off the air. It does **not** run the greeting (nobody to greet), the monologue, the guest intro, the interview, or — pointedly — the show's own sign-off, which is the host's line. Without it the whole running order played regardless and the room-authority rule binned the host's every line underneath, so what aired was the sidekick hosting a show he isn't the host of. The false branch also draws **no audience beats**: `react()` deals from the laugh deck, and a crowd losing it under "I can't say his name to an empty desk" is the wrong three seconds of television.

  **Segment discipline.** The sidekick has exactly three places in the hour — the intro, the monologue, and the goodnight — and is silent between them. He gets one heckle (`sidekick_aside`) and one two-hander (`banter`) placed at two different joke boundaries *inside* the monologue run, never bracketing it, and one throwback (the second `greeting` drawn) on the way to the sign-off. He is absent from the interview entirely. Scattering him through the whole hour reads as a co-host, not a sidekick. The one exception is the `guest_noshow` cover, where filling a hole in the running order in front of the audience is the job.

  **A short segment out of a deep pool, and the crowd doing the timing.** The monologue draws **4–5 jokes** a night (`TALKSHOW_MONOLOGUE`), not the 6–7 it drew originally, and **every one of them lands on an audience beat** rather than most of them. These are one decision, not two. Segment length is what a viewer sits through; POOL depth is what makes it a different show tomorrow — so drawing deeply was spending the only resource that matters twice as fast, and every extra joke a night is another night sooner that a regular viewer starts hearing them twice. The `monologue` pool was tripled to match (57 → 131 lines, `audience` 24 → 64), because a short draw off a small pool is the same show either way. The monologue still reads as the host's own segment: what does that work is the sidekick being capped at two interjections inside it, not the run being long.

  **`[topic]` on every monologue line.** Topic tags started life on the interview pools, where two phrasings of one question made the show look like it wasn't listening; the monologue has the same failure in a different key. The pool holds several jokes about rent, several about the Machine, several about what comes out of the taps — it should — but two in one monologue reads as a man with one subject rather than a man with an act. Two lines sharing a tag can never reach the same episode, so authoring a new joke onto an EXISTING tag is how you say "this covers ground we already cover."

  **`{host}` vs `{host_first}`.** The full name is the marquee name and belongs in the announcer's formal introduction; every conversational line uses the derived `{host_first}` / `{sidekick_first}` / `{guest_first}` token, because two men who have shared a desk for nineteen years don't say "John Akerson" across it. The script used to hardcode "John" into the text — right on air, wrong the moment the host NPC is renamed.

  **The cast has to be awake for any of this.** Studio actors are not vendors and have no `vendor_schedule`; their timetable lives in the channel playlist, reachable only through `npcNextShiftInMins()` on the broadcast bridge. `getNextShiftWakeMs()` in `ai-behaviour.js` consults it alongside the vendor schedule and takes whichever wake-up comes first. Before it did, a studio NPC read as "no schedule", fell through to the 07:00 default, and a host who dozed off at home in the evening was parked on `ai.waitUntil` until the next morning — asleep through his own 22:00 taping while the show aired to an empty desk.

---

## Sports — two codes, one pipeline

Two shows share the `sports` pipeline: **DEADBALL** (baseball, `bc_1783289744953`) and
**CLUSTER PUCK** (CPhL hockey, `bc_cluster_puck`). A script declares its code with
`@sport`, and **that is the only thing that selects a sport module**; nothing else in the
pipeline may branch on it.

**The daily slate** ([proposals/daily-slate.md](proposals/daily-slate.md), Phases 1 to 3
and 4a built). A season is a double round robin: every club plays every other club twice, once
at home and once away, so with eight clubs each plays fourteen games, seven at home, and every
club plays the same number (2026-11-15; before, a day's dropped pairings left clubs a game or
two apart).

- **Slots.** 09:00 and 21:00 (`SLATE_BUFFER_SODS`) are no sport's and never have a game: they're
  the overflow, so no more than three games are played back to back and a game that runs long
  never pushes the next past its gap. The other six (`SLATE_GAME_SODS`) take turns between the
  sports, and the pattern swaps each day, so each sport has three slots a day and the 18:00 game
  every other day (`sportsSlateForDay`, `sportsMatchupForSlot`; the order is SPORTS's).
- **Spreading the games.** `monthPlan` lays a sport's 56 games evenly over the month's regular
  days, so most days it plays two and leaves one of its slots empty as well: four games a day
  across both sports, two or six on a few days of a short or long month. No club plays twice in
  a day, no club is ever two games behind another, and none goes five days without a game. The
  plan is by club index, a function of the club count, the month's length and which days have
  the sport at 18:00 only, and the month's shuffled club order names it. A month too short for
  both legs plays one, so the games stay equal; the gate holds every month the calendar has to
  both.
- **18:00.** On a sport's 18:00 day the planner puts the game whose clubs have had the fewest
  18:00 games that month there, from the next eight in the list, so every club is on KSAB-TV
  within two games of every other. The day's other games go into the sport's other slots by the
  day's seed.

**Cup day.** A season is the in-game month, and its last day is Cup day. Nothing is played
but the two finals, each at its sport's own hour (`season.finalAt` on the sport module): the
Curtain Call at 13:00 and the Coldwater Cup at 20:00. The next season starts at midnight.

- A final is in the slot its hour falls in (`finalSodOf`: 12:00 and 18:00), and starts that
  far into it (`slateStartOffsetMin`: 60 and 120 game-minutes). `slateSportAt` gives a final's
  slot to its sport whatever the pattern says.
- Before its start the final isn't on air (`_gameStarted`, off the seen turn, so it airs from
  its title card), though the slot is its and the park is lit. It's timed from its start
  (`sportsAiringElapsedSec` takes the offset off), paced to a whole slot, and held over past
  its slot like any game that runs long. A boot after its slot finds it by the clock
  (`_finalStillOn`).
- The guide, the Sports app (`broadcast.slotWhen`) and the next-game lookup all say the
  final's real hour (`slateStartHour`).

- **KSAB5** (channel 5, `ch_5_cinqo`) airs every game, live, round the clock,
  from one playlist row of `slot_type` **`sports_slate`**
  ([ksab5-slate.json](../content/media_channel_playlist/ksab5-slate.json)). It lists its
  broadcasts in `conditions.broadcasts` and airs whichever has a game in the slot. A slate
  item ignores the script's `airSlots`. The guide and the TV name the channel plain "KSAB5"
  and the shows plain "Deadball" and "Cluster Puck". "The Cinqo" is for the logo on the game
  broadcasts only, so it never goes in a channel or broadcast name.
- **KSAB-TV** carries the 18:00 game through a **`relay`** row, which has no programme of its
  own and airs whatever `source_channel_id` is showing (`_relayedItem`, one hop only; a relay
  of its own channel or of a relaying channel shows the off-air card, and `content:lint`
  refuses both). On Cup day two relay rows (`conditions.calendar: 'month_end'`, priority 1)
  carry the finals: 13:00 to 17:00 and 20:00 to midnight. Between them the every-day 18:00 row
  relays KSAB5, which has nothing on until 20:00. At equal priority the narrower day mask
  wins, so Saturday's 18:00 show still beats the every-day relay.
- **The handover airs the next game from its title card.** The in-game clock moves a whole
  minute at a time, once a real minute, so a slot is first seen up to `timeScale` game-minutes
  old (40 real seconds at timeScale 3). Seeking that far into the new game skipped Deadball's
  title card and theme when it took over from a hockey game. So a slot the server saw turn
  over (`_noteSportsSlot`, every broadcast tick) is timed from the moment it turned
  (`sportsSegElapsedSec`): every set airs the game from the top, and a set tuned in later
  seeks from that moment. A slot it didn't see start (a boot mid-game, nobody watching at the
  turn) is timed by the clock. On the TV, a change of programme drops the last game's
  sub-screen and score bug (`setProgramName` in tv.js), or the rink held the hockey final
  over the ballgame's title card.
- **A game that runs long keeps the air.** The last game put on air is held
  (`_sportsHold`: its slot, when it started and when its content ends, from the graph's
  `_contentMs`, which is everything but the parked post-game tail). While the clock is past its
  slot and its content hasn't ended, every channel that would show it keeps showing it
  (`sportsAiringSlot`, which the slate picker asks too), and nothing goes on air in its place.
  When it ends, the next game goes on air from its title card, late, started from that moment
  rather than its slot's clock time; it's paced to a whole slot, so it ends late by as much,
  and the lateness carries from game to game until an empty slot (09:00 or 21:00) takes it back. A game
  that finishes inside its slot hands over on the clock as before, and a hold more than two
  slots stale is dropped. The betting heartbeat, venue lights and KSAB-TV's 18:00 relay row
  still follow the clock's slot, so an 18:00 game that runs past 21:00 is cut on KSAB-TV
  (not on KSAB5).
- **The order of the day on KSAB5.** Both sports share the one hold, so the rule is the same for
  each: a game is never cut, the next game waits for it and airs as soon as it ends if it's due
  (late, from its title card), and everything after carries the lateness forward until the
  09:00 or 21:00 buffer takes it back. Whatever the buffer has left after that goes to the desk
  (below). Games are still paced to fill their slot (`SPORTS_GAME_FILL`); only the parked
  final card at the end is given up. The pacing sets how the play reads and what the hold
  measures, so it stays.
- **The KSAB5 Sports Desk** (`_slateMagazineItem`, `assembleSportsMagazine`). When a slate row is
  on and none of its games is (a game's content has run out, `_slateGameDone`, an empty slot, or
  the rest of a buffer), KSAB5 shows a looping results show instead of the parked final or the
  off-air card: each of today's finished games with its score bug and up to two big plays (the
  booth cuts from `sports/facts.js`: hat tricks, grand slams, deaths, fights, late goals), the
  top three of each table from the standings caches, and the next game. Nothing is simulated
  that the slot didn't already play; it reads the same game every TV saw. Lines hold 20 s and the
  loop is seeked off the wall clock, so every set and the ch 7 relay are on the same line. The
  picker asks the slate first on every tick, so a game ending its hold or the next title card
  takes the air back at once. A game counts as finished when its slot is before the clock's and
  it isn't held, or it's held and its content has ended (`magazineFinished`). A featured script
  (KSAB-TV's own row) still parks or rolls its recap reel; only the slate gives way. The desk is
  voice-over over cards, not the 3-D desk set: that needs a desk sequence of its own.
- **The highlight shows** (`assembleHighlightShows`, [sports/highlight-show.js](../plugins/broadcast/sports/highlight-show.js)).
  When a sport has a `media_graphics` row of type `magazine`, the desk above is that league's own
  studio show instead: **Dead Reckoning** for Deadball (Chip Vega and Dusty Merriman) and **The Sin
  Bin** for Cluster Puck (Tug Brennan and Rennie Gault), back to back on the loop, the sport whose
  game finished last first. The programme name follows whichever is on (`highlightShowAt`). Each
  show runs as long as its content: the open, every finished game today (yesterday's when none has
  finished yet) with its final card and its replays, then the table, the leaders, the season's
  storylines and a guest in an order of the day's own, the next three games of its sport with the
  season series and a pick, and the sign-off. The loop is `SHOW_EDITIONS` (four) of each show, turn
  about, each cut and talked over differently; every other one runs the day's best five as a
  countdown instead of going game by game. The guest is one of the desk reporters (`guests`), a former player
  (`formers`, content only) or the day's best player on the line from the room.
  - **The replays are the play that aired.** `candidatesOf` in
    [sports/highlight-reel.js](../plugins/broadcast/sports/highlight-reel.js) goes through a game for
    the plays worth running, and `finish` adds what's on the game's **tape** (`_tapeOf` in index.js):
    the payload the broadcast sent for that beat. Deadball's payloads are a function of the game and its
    seed. Cluster Puck's are the narrator's own (`ctx.onPlay`), kept as the game's graph is built, and a
    server that started since builds the graph again. A long ballgame skips at-bats to finish in its
    slot; a play from those can still make the show. The league's furniture (the table, the mound,
    the game's own replay) is taken off a payload before it's sent again.
  - **Nothing repeats back to back.** `cutReel` picks the best running order with no two plays of the
    same look (`goal`, `save`, `post`, `hit`, `fight`, `death`, `homer`, `bat`, `strikeout`,
    `doubleplay`, `catch`, `steal`) in a row, from one game to the next and one edition to the next
    too, and at most two fights a show. No play is run twice in a loop, and a conversation comes back
    only once every other that fits has been had.
  - **Storylines** (`seasonStorylines`) are worked out from the season's results every time, never
    stored: a winning or losing streak of three or more, a surge or a slide over the last five, a
    title race, a runaway leader, the basement, a rivalry (two or more meetings kept close or
    split) and a recent upset. They move with the results, so the show tells them all month.
  - **The booth uses them during games** (`boothSegments`, built by `boothSegmentsFor` and handed
    to both narrators as `booth`). Before the first pitch or the drop: the storyline about tonight's
    clubs with its card, and the league leader if he's playing. In the breaks, round the league:
    the day's earlier finals of the same sport with their cards, another club's storyline and the
    next game with its series. Cluster Puck splits that over its two intermissions; Deadball's
    stretch takes both. At the end, what tonight did to the story (a streak extended or ended, the
    season series, a result between the top two) and a plug for the show. Lines are the show's
    `booth.*` pools; a co-host turn is the analyst's. A Cup or Curtain Call night skips the end
    lines, since the celebration has the air.
  - **Every line is content.** The row's `pools` are whole conversations: turns for `h` host, `c`
    co-host and `g` guest, each with how excited it's said (`excite`, 0 to 1) and a `mood`, and for
    the conversation an `if` on the game's facts and a `card`. They're picked off a stream seeded by
    the day and the finished set, so two nights differ, and one whose tokens the game can't fill is
    never picked. A missing pool drops its segment. After each game's replays the hosts talk about
    why it went that way (`why`), over a graphic of it: a chart of the shots or hits, who led, the
    player of the game, the starters. Edit the lines in
    [booth/dead-reckoning.mjs](../scripts/content/booth/dead-reckoning.mjs) and
    [booth/sin-bin.mjs](../scripts/content/booth/sin-bin.mjs), run
    [build-highlight-shows.mjs](../scripts/content/build-highlight-shows.mjs) (`--check` writes
    nothing), then `content:import`. `tidy` makes one of anything singular and capitalises each sentence.
  - **The cards** are `sportsfx` of kind `show`, a `page` each (open, final, replay, react, top, table,
    leaders, story, guest, matchup, close, and `panel`, a conversation's own graphic), drawn by
    [tv-showcard.js](../client/game/js/panels/tv-showcard.js) in the show's colour and the clubs' own
    colours and crests, with the line along the bottom. That's the flat picture's. Every page also
    carries the **rail** (`rail`): what's on now, what's next and the day's scores, along the foot of
    either picture until the programme changes (`_showRail` in tv.js).
  - **On the 3-D set the hosts are never covered.** `showPanels` turns a page into the sequences' own
    graphics (`panels/seq-panels.js`), and `liveGraphic` in sequence-player.js puts them beside
    whoever's talking: `planUp` gives everybody one shot that leaves the same side of the picture
    free, measured by `client/shared/seq-clear.js`, and holds those shots while the graphic's up. A
    speaker with no such shot takes it down. A replay is full frame, with the hosts in a named box in
    the corner (`box` in tv-stage.js). On the `react` page after it the picture's back on the set and
    the play carries on running on the monitor beside them, and on the flat picture it's squeezed to
    one side with its numbers. A host's name goes up on their first line that has the foot of the
    picture free (`supers`).
  - **Who's on the set.** Each show brings its own two hosts. Its guest is sent ahead dressed and
    marked `later`, so they take the chair when they first speak; somebody on the phone is `heard`
    and never seen.
  - **How a replay runs.** The page carries the payload (`replay.gd`), and the TV runs it full frame in
    the real rink or park (`_mountReplay`): once at real speed, then slowed down from other angles, a
    wipe between each, stopping on the moment with a ring round the man who did it. The rink's and the
    park's views share one clock for that, [replay-deck.js](../client/game/js/panels/replay-deck.js):
    a list of passes (`from`, `to`, `rate`, a camera), cut and stretched to the seconds the page has.
    [rink/deck.js](../client/game/js/panels/rink/deck.js) plays the shift again off screen and keeps the
    clip the game's own replay would have; [diamond/deck.js](../client/game/js/panels/diamond/deck.js)
    stages the play again for each angle. Both take a second or so, so the play goes ahead of its page
    (`cue`, about six seconds before) and is rolled a slice a frame. The first page of a show warms the
    building it'll need. [tv-replay.js](../client/game/js/panels/tv-replay.js) draws what's over the
    picture from the view's `deckState()`. With reduced motion a replay is one still an angle.
    That view is the set's own copy, made in the browser: nothing reaches the server, so nobody
    watching a game in that park sees it. A replay with no payload, or a set with no 3-D, draws the
    play diagram seeded by the man and the moment. On the `textgames` rung each card is characters.
    `tools/sandbox/show-cards-test.html` puts every page up from a simulated game, and
    `show-live-test.html` airs a whole edition on the real TV.
  - **The set's cameras** on a show with no direction track are `autoShot` (client/shared/sequence.js):
    a hard cut on a change of speaker, never back onto the camera on air, only cameras that see the
    speaker's face, and the coverage rotated (medium, close, over the last speaker's shoulder, a
    two-shot, a wide now and then). The same speaker going on holds the shot on air
    (sequence-player.js `goOn`) rather than cutting, for three lines. A guest the stage wasn't given
    takes a seat on the running set (`liveCast`); the set never restarts mid-show.
- `sports.game` fires once per game however many channels carry it, keyed by broadcast and
  slot. A park's lights follow the game being played there, not the channel.
- **The grounds' picture** (phase 4a). The game is played whether or not it's filmed; what
  KSAB5 gets is a picture, sent from the ground by its OB deck. `sports_pools.venue.site`
  names the pressbox (`ob_zone_id`) and the camera positions (`camera_zones`):
  `zone_hughson_pressbox` with `zone_hughson_stands` and `zone_hughson_nine`, and
  `zone_slush_pressbox` with `zone_slush_stands` and `zone_slush_rinkside`. Each pressbox has
  an OB deck (`flags.ob_deck`, `uplink_channel: ch_5_cinqo`) and each position a
  `media_cameras` row with its `broadcast_camera` furniture.
  - `groundCoverage(script, channel)` is covered when `_feedDeckLive` finds the OB deck bound
    to the channel, running, in a pressbox that isn't blacked out, and at least one camera in
    `camera_zones` works: listed by `_camerasIn`, its furniture not `flags.broken` (or out of
    hp), its room not blacked out. Otherwise it gives the cause: `power`, `deck` or `camera`.
    A venue with no `ob_zone_id` is always covered. Sync and query-free.
  - **The lost picture** (`_sportsOnAir`). The walker keeps walking the game, so it stays on
    the clock. While the ground isn't covered the first beat is the card, a line from the
    script's `lost_picture` pool with `{venue}` filled (an engine line naming the venue if the
    pool is empty), carrying the score bug. Later beats only move the score bug. The relay
    checks the source channel's feed (`item.relayedFrom`), so ch 7 shows the same card.
    Standings, betting, lights and `sports.game` don't read the picture.
  - `uplink on|off` is the switch on an OB deck as on the portable case. The feed monitors in
    KSAB5 Production (`flags.feed_monitors`, `furn_ksab5_monitors`) show each ground as live,
    dark with the cause, or no game, from the same `groundCoverage`.

Deadball's sub-screen is the 2-D Gameday view ([gameday.js](../client/game/js/panels/gameday.js)).
A high-fidelity 3-D one on Rinkside's pattern, with a 1990s arcade look and the park inside the
Curtain on Halcyon Fields, is planned in [proposals/deadball-glass2.md](proposals/deadball-glass2.md)
(Phases 0 to 4 built; the park in 3-D is on by default: see the Grandstand below, and its sound in
[systems-deadball-sound.md](systems-deadball-sound.md)). The park is on the map too, as the Charles
B. Hughson Coliseum on 25 tiles of Halcyon Fields, and its light towers come on while Deadball is
on air ([proposals/hughson-coliseum.md](proposals/hughson-coliseum.md)).

**The Gameday payload** is built by a pure module,
[sports/baseball-gameday.js](../plugins/broadcast/sports/baseball-gameday.js), which the
broadcast attaches to the line that calls each play and which the gates run without a server.
An at-bat payload carries the batter and pitcher, the play's kind, outs and RBI, the bases
before and after, the pitches, the line score so far, `sport`, and `bats` and `throws` (from
the names, so a player is the same in every game; a switch hitter also gets `switchHitter`).
A half-inning break carries `phase: 'half'` and nothing to animate.

An at-bat also carries `moves`, every man's fate on the play, lead runner first and the batter
last: `{ from, to }` to a bag or `to: 4` for a run, `{ from, out }` put out at a bag (0 for a
batter who never left the box), or `{ from, off }` for a runner cleared by an inning-ending
play. A v1 game keeps only which bags are occupied, so `runnerMoves` works the moves out from
the bags before and after, the kind and the change in the batting side's score (not the RBI: a
run can score without one). Runners can't pass each other, which makes the answer unique. The
views only animate them.

An at-bat that put a ball in play also carries `play`, decided on the server by `synthPlay` in
[sports/baseball.js](../plugins/broadcast/sports/baseball.js) so the picture and the booth's line
agree: what it was off the bat (`t`: a grounder, a liner, a fly or a pop-up), its spray (`dir`,
degrees off centre, negative to left), the exit speed and launch angle (`ev`, `la`), how far out
it was fielded or came down (`d`), the fielders in the order it went through them, numbered as a
scorer numbers them (`f`, `[6, 4, 3]`), the fielding grade (`g`: routine, ranging, diving,
sliding, leaping, barehand or rail), the batter's legs (`sp`), and where they apply the man who
dove for a hit and missed, the throw, the wall, the slide, the kind of home run and the kind of
error. It's seeded off the at-bat with a salt of its own, so it never touches the sim's stream.
The field it's judged on (where the nine stand, shaded to the hitter's pull side, how far a ball
carries or rolls, how far a fielder gets in the time) is
[diamond/play.js](../client/game/js/panels/diamond/play.js), which the 3-D park reads too, so a
play the server grades a dive is one the park can show as a dive. Every candidate is drawn round
the man who has to make the play and kept with the chance a play that hard gets made, so most
outs are routine and a hit goes where nobody could get to it. The play's tags open the line pools
that agree with it ([bsm-format.md](bsm-format.md#lines-that-agree-with-the-play-baseball)), and
the 2-D view draws the ball to the man it names and on through the bags the outs were made at.

**The booth and the pacing** ([sports/baseball-booth.js](../plugins/broadcast/sports/baseball-booth.js),
[sports/baseball-pacing.js](../plugins/broadcast/sports/baseball-pacing.js)). Every plate appearance
in regulation is called, and between them Chip Vega and the colour man, Dusty Merriman (`@analyst`),
talk: who's up and his season, the pitcher's stuff, how a man's season sits against his type,
tonight's storylines, the situation and two men passing the time (the pools are listed in
[bsm-format.md](bsm-format.md#the-booth-between-the-plays-baseball)). Each plate appearance gets an
even share of the slot. The booth's talk before the pitch goes out over the pitches: the at-bat's
payload rides its first line with `lead: true`, so the park starts the at-bat as the talk does, and
the call is a line of its own (`call`) that the wire sends as `hasGameday: 'call'`; the park holds it
till the ball lands, or shows it at once if it has. With nothing to say, the payload rides the call
as before. Each line holds about as long as it takes to say; the play is timed by the park's own
clock ([diamond/timing.js](../client/game/js/panels/diamond/timing.js): `landBy`, `afterLand`), so the
call ends no sooner than the play lands and the next payload waits for what the park does after it,
a home run's trot and replay included. The booth's lines are optional: a short slot loses the least
needed first, spread through the game. At the live 3:1 clock a plate appearance averages about
36 s; at 1:1 about 100. Before this every line held the slot's even share (22 s at 3:1), and the park
stood still for most of it. That was the freeze between at-bats.

A line holds 64 ms a character and 0.7 s (fitted to Chip's and Dusty's reads on air, 97% of lines
inside it), and a long slot's spare time goes to the plays, never to the gaps between speakers: each
play gets a like share on the last line of its group, so the park pitches through the first 60% of
the span, the call comes on the landing, the answer straight after it, and the quiet falls while the
park resets. Until 2026-12-18 a long slot scaled every hold, up to three times: at the live clock 35
of a game's 59 minutes were silence after a line, a call held 23 s with Dusty's answer after it, and
two lines of talk stood 1.6 s apart. Now the answer follows the call by a median 0.8 s, two lines of
talk stand 1.2 s apart, and since the booth's budget per plate appearance is counted in the same
holds it says more: 535 lines a game to 392. At 1:1 the slot is still mostly silence, now after each
play rather than between lines: the park's pitches top out at 34 s, and the booth runs out of
things to say. Fixing that is more booth talk, not pacing.

A play that puts a man in scoring position and leaves him there gets a line after it (`risp`): a
hit, a productive out, a steal or a ball that got by. Late in a close one he's the tying or the
go-ahead run (`risp.tying`, `risp.ahead`); on third with fewer than two out a fly ball scores him
(`risp.third`); with two out he's running on contact (`risp.twoout`). Twice a half-inning at most,
and it stands in for the next man's `sit.risp`.

**The Curtain Call in the booth.** In a final the booth is given the final's facts, the same ones
its pre-game package shows (`finalPackage`'s `facts`): at the changeovers from the 2nd to the 5th,
how the club coming up got there (`final.road`: its record, its place, its last ten, its streak), and
once from the 4th the season series between them (`final.series`). From the 6th, in a big spot, a
line about the pressure (`final.pressure`); from the 7th, how many outs the leading side is from the
title (`final.outs`); each once a half and three a game at most. After a run, what it does to the
game: the lead changing hands, the game tied, or a lead stretched from the 6th (`final.stakes.*`).
Every call in a final runs hotter (the narrator's `exciteFor`), and the lean-in before a pitch comes
in a smaller spot.

**Styles.** Each man has a style from his name (`pitcherStyleOf`, `batterTypeOf` in
[sports/baseball.js](../plugins/broadcast/sports/baseball.js)): a pitcher's mix of pitches and his out
pitch, his delivery and his tempo (quickness, which the sim's steals already read); a hitter is power,
contact, glove or balanced, and quick on his feet when `speedOf` says so. A pitcher's pitches in the
park are drawn from his mix (`synthPitches` takes his style; the draws are the same, so only what was
thrown changes), and strike three is his out pitch a little over half the time. The sim's outcomes
never read a style, so games that have aired replay as they aired, and a power bat can have a lean
season, which the booth makes a storyline of.

**The bullpen and the dugout (sim v5, built; on from the day after `@sim 5` reaches the server).**
Each club has a manager, a pitching coach and six relievers in its roles' order (the closer, the
setup man, three middle men and the long man), from the `.bsm`'s `::bullpens` block into
`sports_pools.bullpens`. The pens are the clubs' for good: they aren't dealt or traded with the
thirteen. In [sports/baseball.js](../plugins/broadcast/sports/baseball.js) (`PEN`, `simGameV2`):

- A pitcher has a pitch count, and it's the park's: each at-bat's pitches are `synthPitches`' off
  the at-bat's own seed, and `pitchCountOf` replays their draws to count them. Past 78% of his limit
  he tires, and three men on in a row in an inning rattle him; either leans the at-bat table toward
  walks and hits (`TIRE`), read against the one draw the at-bat always took. A reliever is fresh, and
  the closer and the setup man have the best stuff (`PEN.edge`). A starter's limit is 94 to 118
  pitches off his name, and a manager's hook (`hookOf`, off his name) moves it 10 either way.
- The manager calls it before every batter and before every half in the field, off the dugout's
  own stream (salt 0x4d47), so every play draws what v4's did. A man past his limit, shelled, or
  tired late with the tying run up comes out; a man in trouble gets the pitching coach first, once
  an inning and three times a game at most, and if it goes on after that the manager's trip is the
  second one and takes the ball. A close game's 8th is the setup man's and its 9th the closer's, and
  an old-school manager leaves a starter who's cruising out there. Somebody starts throwing in the
  pen when the starter's getting there.
- Over a season of the real pens: starters average 5.7 innings and come out in the 6th or 7th at
  about 97 pitches; a side uses 3.4 pitchers; a game has 4.8 changes and 1.5 visits; scoring is
  within about 1% of v4's.
- The beats carry `pc` (his count before the play), `mound` on the play after a call (a visit or a
  change, with who, why and whether it was between innings, when the half's start carries it too)
  and `warm`. A side's `pitchers` is everyone who pitched; `pitcher` stays the starter. `dugouts` is
  the game's staff and pens.
- The ledger (`foldGame`) charges a run to the man who put its runner on, gives the win to the
  pitcher of record (a starter needs five innings), the loss to the man charged with the go-ahead
  run, and keeps saves (`sv`) and blown saves (`bs`). With one pitcher a side these rules give what
  they always gave, so every v1 to v4 ledger is unchanged. A payload's `pl` carries the saves sixth
  once a man has one, and the park's pitcher card shows them where a starter's shows strikeouts.
- The booth calls each trip before the man coming up (`mound` in baseball-booth.js, the `mound.*`
  pools), counts the pitches late (`tonight.pitcher.count`) and knows a closer's saves.
- The 3-D park plays the trip before the at-bat
  ([diamond/mound.js](../client/game/js/panels/diamond/mound.js)): the coach out of the dugout and
  a word behind the mound with the catcher, 14 seconds; or the manager out, the starter walking off,
  the new man jogging in from the pen down the line and the ball handed over, 26 seconds
  (`TRIP` in diamond/timing.js, which the pacer adds to the play's landing). A change between
  innings is the changeover's. `scripts/shapes/mound-smoke.mjs` stages every trip of real v5 games.

The broadcast adds `hold` to every payload (for Deadball the time to the next payload, booth lines and all, `holdSpansGap`; for hockey how long its own line holds, in ms), and the league
table, `leaders` and `season` (its number, `regular` or `final`, and the seeds in a final) to the
game's first payload only; a late tuner's catch-up carries all three. `leaders` is five a race
from the season's fold (`gamedayLeaders`): `hr`, `avg` and `sb` for the hitters, `k` for the
pitchers.

Every play also carries the batter's and the pitcher's season lines as they stood before it:
`bl` is [AB, H, HR, RBI, SB] and `pl` is [W, L, outs, ER, K]. They start from the standings
fold's every-man ledger (the games before this one) and are folded forward through this game
(`nightLines`), so a late tuner's numbers match everyone else's. A steal, a caught stealing and
a double steal carry `plate` and `pop`, the pitcher's time to the plate and the catcher's pop
time in seconds, from the quickness and the arm that decided the play, and a steal carries `sb`,
the runner's steals with this one. As each line airs, `gamedayOnAir` adds `wx`, the weather over the park's
site (`sports_pools.venue.site`, carried over a rebuild by `build-deadball.mjs`): the tile's
weather `word`, `precip` and `rate` from the in-memory weather cells, and any city-wide `event`
such as an ion storm; and `clock`, the minute of the day it aired at, which the 3-D park's sky
follows. Both are read on air rather than at assembly, because the cells drift across the city
during a game and the sky darkens through it. A script with no site sends neither.

`scripts/shapes/gameday-smoke.mjs` plays real games through the 2-D view and checks that every
play lands, its runners end where the sim left them, and every ball in play goes to the man its
play names and ends where the play says. `scripts/shapes/variety-smoke.mjs` runs a season of
seeded plays: grounders pulled about three times in five and fly balls spread more evenly, exit
speeds from about 50 to 115 mph, every fielding grade, double play, kind of home run and error,
and a play that opens every suffixed line pool. Regress checks every play against its kind and
the sim, that building the payloads leaves the game as it was, and that a bare line pool names no
direction. `tools/sandbox/deadball-park-test.html`
plays the same in a browser, with the script's lines, for screenshots and tuning by hand.
Regress pins the sim itself: a hundred seeded games and four finals, every at-bat and every
pitch, hash to a recorded value, because the standings and the recaps re-simulate games that
have already aired. A viewer with the sub-screen open is sent about 91 payloads a game, about
85 KB with the weather (measured over eight graphs on 2026-10-11), and about 5 KB more with the
men's lines and the leaders (37 bytes a payload and 1.6 KB once, measured on 2026-10-12), and
about 4 KB more with the plays (about 52 balls in play a game at about 75 bytes each, measured
on 2026-10-12). It was 116 KB when the table rode every payload.

### The park in 3-D (the Grandstand)

tv.js mounts baseball through
[gameday-grandstand.js](../client/game/js/panels/gameday-grandstand.js), on by default wherever
WebGL2 and float targets work. To keep the 2-D Gameday in a browser, set the localStorage key
`deadball.grandstand` to `'0'` (in the console: `localStorage.setItem('deadball.grandstand', '0')`)
and reopen the Gameday; with it, none of the park's own modules load. It has the same five methods as
the other two views. Its first open downloads about 0.7 MB of compressed scripts (the clip
library is a third of it), the 0.7 MB face atlas and 64 KB of display fonts, against 45 KB for
the 2-D view; the browser keeps them after that. When the 3-D view can't draw (no WebGL2, no float target, a
shader that won't build, a lost context), it hands over to the 2-D view with the last payload and
the booth's line.

Built so far (Phases 1 and 2 of the plan):

- the park from the venue's defaults, built by the pure
  [gl/ballpark-mesh.js](../client/game/js/panels/gl/ballpark-mesh.js) from
  [diamond/geo.js](../client/game/js/panels/diamond/geo.js): the field, the padded wall with its
  distances, the foul poles, the bleachers and the batter's eye, the lower bowl, the upper deck,
  a straight backstop wall `FOUL_GROUND.back` (44 ft) behind the plate with the Diamond Club's
  rows on it and no net, six light towers whose lamps the venue says work or not, and the scoreboard;
- [gl/ballpark.js](../client/game/js/panels/gl/ballpark.js), the WebGL2 renderer: the towers as
  the only lights, GGX in linear light into `hdr.js`'s multisampled float target, the field painted
  in the shader under the infield canvas ([diamond/dirt.js](../client/game/js/panels/diamond/dirt.js)),
  the crowd instanced over the seats, then bloom and a filmic curve. It takes `hdr.resolve()`, not
  `composite()`, so it grades its own frame;
- the scoreboard's lamps lit from the payloads by [diamond/board.js](../client/game/js/panels/diamond/board.js):
  the line score, the count and the names, in a 5×7 matrix face;
- the shots in [diamond/camera.js](../client/game/js/panels/diamond/camera.js) (batting view,
  centre field, high home, the first-base camera, the bag, the third-base camera, the sky), each
  with its GL matrices and the same pinhole worked out by hand;
- a score bug, the booth's line and the cards in HTML over the canvas;
- the frame round it (Phase 1b): four of the towers draw shadow maps of whatever casts
  ([gl/spotshadow.js](../client/game/js/panels/gl/spotshadow.js); the players will, in 1c), the
  night air is `fog.js`'s height fog with each tower's light scattered in it, the depth the frame
  was drawn with is blitted out of the multisampled target for ambient occlusion at half size
  (`createDepthSSAO` in `ssao.js`) and for the lens, and
  [gl/broadcast.js](../client/game/js/panels/gl/broadcast.js) draws the lens (depth of field per
  shot: the long lens softens the crowd), the curve and the grade. The grade is `arcade` (full
  saturation, a contrast curve, warm highlights over cool shadows, sharpening, a vignette),
  `broadcast` (the period's video: lifted blacks, soft colour, aperture correction, the CCD's
  smear off the lamps) or `none`, and tube glass can go over either. The sandbox takes `?grade=`
  and `?tube=1`;
- the players (Phase 1c): [diamond/cast.js](../client/game/js/panels/diamond/cast.js)
  puts each payload's people where they stand (the nine in the field, the batter in the box for his
  side of the plate, the men on base leading off, on deck, the coaches and four umpires), and
  [gl/ballplayer-mesh.js](../client/game/js/panels/gl/ballplayer-mesh.js) builds each one's body
  from a pose by IK, with the street figure's head and its face from the atlas, and a cap, a
  batting helmet or a mask fitted to the skull. A lefty is his pose in a mirror. What a player
  looks like and his number come off his name, or off his club and position where the payload
  doesn't name him, and [diamond/kits.js](../client/game/js/panels/diamond/kits.js) paints the
  kits: the clubs' nicknames and the numbers on placeholder colours until the clubs bring their
  own (Phase 5). The players cast the towers' shadows. Since Phase 2a they're skinned: each body
  is built once in the rig's bind pose ([diamond/rig.js](../client/game/js/panels/diamond/rig.js),
  twenty bones from the pelvis to the bat) with four bone weights a vertex, and the GPU moves it
  into any pose ([gl/skin.js](../client/game/js/panels/gl/skin.js), a palette of bones in a float
  texture, a row a kit slot). A body is kept for who a player is and what he wears, not where he
  stands, so a runner keeps his round the bases and a new payload builds only its new people. The
  fielders stand where the server's plays start them (`fieldSpots` in
  [diamond/play.js](../client/game/js/panels/diamond/play.js)), shaded toward the hitter's pull
  side, so a hitter from the other side moves them over.
  Their motion is the clip library (Phase 2b): [diamond/anim.js](../client/game/js/panels/diamond/anim.js)
  plays clips keyed in the rig's pose language, from `content/animation_clips/` baked to
  `diamond/clips.js` by `npm run clips:bake` (the Modelshop's Pose Lab keys them, Phase 2e),
  with the glove reaching for the ball, the head
  turning to it and each player's own way of doing it off his name. The library holds the pitch
  (Phase 2c): the pitcher's deliveries from the stretch and the windup for each arm slot, the
  hitter's load, swings, take and check swing, the catcher's receive, block and throw back, and
  the umpire's calls, three ways to ring up strike three among them. It holds the play too
  (Phase 3b): the runs (a jog, a run and a sprint), pulling up, the hitter out of the box for
  each hand, three slides; ground balls taken routine, backhand, forehand, diving either way and
  barehanded; the throws over the top, from the knees, the flip and the crow hop; the first
  baseman's stretch and scoop, both double-play pivots and the relay; the outfielder's charge
  and throw; catches camped, running, diving, sliding, at the wall and over the rail, and the
  catcher's pop-up; a fielder watching one go; and the base umpires' safe and out. And the plays
  on the bases (Phase 3d): the catcher's throw from the crouch to second and to third, the tag
  astride a bag for a runner coming from ahead or from beside, the first baseman's tag on a
  pickoff, the pickoff move (a right-hander's jump turn, a left-hander's step), the dive back to
  first, up off the ground from either slide, and a ball picked up where it lies. A clip that
  travels carries its frame with it (`root`), and the world carries the player on by it;
- the pitch (Phase 2d): [diamond/director.js](../client/game/js/panels/diamond/director.js) stages
  each at-bat in a world ([diamond/world.js](../client/game/js/panels/diamond/world.js)) stepped
  at 120 Hz while it plays. The ball flies from the pitcher's hand at its real speed to exactly
  where the payload says it crossed the plate, bending by its type
  ([diamond/flight.js](../client/game/js/panels/diamond/flight.js)), and every clip is lined up on
  it: the delivery's release, the swing's contact, the mitt's catch, the flinch of a hit batsman.
  A swing meets an inside pitch out in front and lets an outside one travel, and the hands carry
  the bat to the outer edge with the body leaning after them. The budget is 0.6 of the payload's
  hold, kept between 13 and 34 seconds ([diamond/timing.js](../client/game/js/panels/diamond/timing.js)
  `budgetOf`, which the server imports to size its lines), and the director spends it in the plan's
  order: every pitch cut in at the stride, then each one's reaction (the hitter in close-up, with
  the umpire's call), then the pitcher's whole motion and the set before it, then one look over at
  a runner (with men on, the pitcher holds his set and turns his head to the man he can see, on the
  third-base camera) and one practice swing (the hitter steps aside and open after a foul, a miss
  or a pitch of his choosing and swings on his camera, back in the box under the next cut in), then
  the throw back and the walk up to the rubber, then more looks and a second practice swing. In
  full a four to six pitch at-bat takes 25 to 34 seconds; at a 45-second hold it's the set and the
  reaction on every pitch, and at 30 seconds the quicker cut-ins. A long at-bat on a short hold
  leaves pitches out of the middle and the count goes through them. Every jump from one moment to the next is under a cut. Strike three, ball
  four and a hit batsman are played in full, the hitter walking off or heading to first, and a
  strikeout and a walk get their splash words. Everything the park does is heard on its moment
  through the park's mixer ([diamond/sound.js](../client/game/js/panels/diamond/sound.js)); the
  bank, the mix and the voices are in [systems-deadball-sound.md](systems-deadball-sound.md);
- the ball in play (Phase 3c): [diamond/plays.js](../client/game/js/panels/diamond/plays.js)
  plays out the payload's `play` as the server decided it. The ball goes off the bat on the
  spray, at the exit speed and launch angle the server drew: one on the ground rolls on play.js's
  own roll and comes up off its last hop into the glove, one in the air comes down in its hang
  time, and one over the fence lands in the seats. The seven set as the pitch comes and every
  head follows the ball. The man who fields it runs to where his clip puts the glove on the ball
  at the moment the server said, in the clip for his grade: the ground ball taken routine,
  backhand, forehand, diving or barehanded, the catch camped, running, diving, sliding, at the
  wall or over the rail, the catcher's pop-up, or the outfielder running a hit down. The throws
  go man to man (to first, to the pivot at second and on, to the cutoff), each turned so the
  hand's own way at the release points at its man, out of the hand at the release and into the
  glove at his catch, and held until he can be there. The batter comes out of the box and runs
  to first at his own legs' pace, never ahead of the ball on an out there, and pulls up through
  the bag; the base umpire calls it. Errors play too: the ball booted and picked up again, through
  the legs to the man behind, dropped out of the glove, past the first baseman or into the
  stands. The high camera from home follows the ball, tilting up for a pop-up and closing in on
  one far out; a play at first cuts to the first-base camera as the throw goes, and a long fly to
  a camera behind the man under it. The men on the bags run the payload's `moves` (Phase 3d,
  [diamond/bases.js](../client/game/js/panels/diamond/bases.js)) at their own legs' pace, the
  sim's speedOf: round the bags on a bowed turn, into a slide where the play says, home over the
  plate and off toward their dugout. A man holding goes back to his bag; one tagging up leaves it
  on the catch; one forced out gets there after the ball, and the base umpire calls it. The batter
  rounds first on a single to the outfield and comes back, and trots round on a home run. A throw
  to a bag a man's safe at waits for him, and the play lands with every man on his bag and every
  run in; a man still running once the ball's back in gets the camera at the bag he's going to
  (the plate, third or second), but only after the primary play: the cut waits half a second past
  the last catch and, on a play at first, the umpire's call there, so the picture goes batter,
  ball and fielder, then the runner. On ball four or a hit batsman the batter trots to first, every
  man forced trots up a bag and a man not forced walks back to his. When the booth skips an
  at-bat and the next one starts from other bags, it opens on the wide shot over the city while
  everyone takes their places;
- the changeover (Phase 3d): on the third out, once the play's landed, every man on the field
  jogs off to his side's dugout, the fielders to theirs and the men on the bases to their own,
  and the high camera watches them go. A dugout is a recess let into the lower bowl's front up
  the line (the visitors' on the third-base side), and its spots are a row inside it, handed out
  by when the men get there, the first man in
  to the end furthest from the field, and a man holds back a beat where he'd pass too close to
  one gone before him. At the break the side taking the field runs out of its dugout, the
  catcher first and then the pitcher and the rest a third of a second apart, and the pitcher
  throws his warm-ups to the catcher and takes the ball back, as many as the hold has room for
  (four at most), under the break's graphics;
- the plays on the bases (Phase 3d,
  [diamond/runs.js](../client/game/js/panels/diamond/runs.js)): a `phase: 'run'` payload is
  staged as an at-bat is, on its one pitch (`runPitch`: a fastball away for a steal, a breaking
  ball in the dirt for a wild pitch, one on the far corner for a passed ball) or its one throw
  over, with the board at no balls and no strikes, since the man's up and hasn't seen a pitch. A
  steal's delivery from the stretch is played at the tempo that gets the ball to the mitt on the
  card's time to the plate (`plate`), and the catcher throws in what's left of the pop time
  (`pop`) once the ball's in his hand, so the card's clocks are the picture's. The man covering
  (the second baseman with a right-hander up, the shortstop with a left-hander, the third baseman
  at third) takes it astride the bag and puts the tag down, and the runner breaks so his slide is
  in a beat before the tag when he's safe and just after it when he's out, his lead taking up
  what no jump will. A throw over is the pitcher's pickoff move to the first baseman at the bag,
  the runner diving back in time or, on a pickoff, a beat late. A wild pitch skips off the dirt
  past the block and a passed ball goes off the end of the mitt; either rolls to the backstop and
  the catcher picks it up where it stops, every man moving up a bag while he does and the pitcher
  covering the plate when a man comes home. The base umpire calls it, a man out jogs off, and
  once it's done the man who took the throw jogs back to where he plays and a man safe steps onto
  his bag; on the third out the man who made the tag steps off past the bag, away from the man he
  got, and everyone goes off once that man's up. The camera cuts to the bag as the throw goes
  (first on a throw over), and to the backstop camera when a man scores on a pitch that got by; a
  steal's card goes up with the call;
- the spectacle (Phase 3e, [diamond/spectacle.js](../client/game/js/panels/diamond/spectacle.js)
  plans it, [gl/spectacle.js](../client/game/js/panels/gl/spectacle.js) draws it): a comet's tail
  down the ball's way on a ball hit 100 mph or harder and on every home run, gone once its flight
  is over; sparks off the bat at contact on a ball hit that hard; and after a home run or a
  walk-off, six shells over the outfield (nine on a grand slam, twelve on a walk-off), each rising
  from behind the bleachers and bursting over them. All of it is light added over the frame, so it
  blooms, and pure in time, so a stopped clock or a replay draws the same picture. A home run gets
  its own camera: once it's clearly gone, the shot rides beside the ball on the side nearer the
  middle of the field, stops 45 ft short of the wall and watches it into the seats; then the wide
  shot over the outfield as the first shell goes up, and the trot: the cameras go round the bags
  with the batter, each bag's a beat before he gets there, to the plate's, where the men who scored
  ahead of him wait up the first-base line and are up with their arms over their heads as he comes
  in ([diamond/bases.js](../client/game/js/panels/diamond/bases.js) `welcome`). He's home about 21 s
  after the ball comes down, and the park holds on the plate until he's set off for the dugout. Its
  distance and its speed off the bat take the pitch speed's box. The shells go up more than a
  third of a second apart, so no second has more than three bursts in it;
- reduced motion (Phase 4a), the Motion switch or the system's setting, read as each play is
  staged: the cameras that would follow the ball hold still and cut instead, each framed on where
  the ball's flight ends and cut to the next as the next throw goes, never within a second of its
  last cut ([diamond/plays.js](../client/game/js/panels/diamond/plays.js) `stillShots`); no camera
  rides with a home run and none of the spectacle is drawn; the graphics come up still. The 2-D
  view draws no trails, no wipe on a cut and no celebration, and runs no idle loop between plays;
- the play by play in words (Phase 4a): with Play by Play on (`accessibility plays`, on by
  default), both views write into a polite live log for a screen reader each pitch as it's thrown,
  in the words gameday.js `pitchText` makes of the payload the picture throws it from ("88 slider,
  swinging strike, 1 and 2"; the last pitch says ball four or strike three instead of the count),
  the booth's line as it goes up, and every card and splash word. The 3-D view also says the
  matchup with both season lines, a steal's card with its clocks and a home run's distance, and
  its board in words carries the leaders' table between innings, so nothing on the hidden graphics
  canvas is only a picture;
- the crowd (Phase 4c, [gl/crowd.js](../client/game/js/panels/gl/crowd.js)): every fan is
  [gl/fan-vat.js](../client/game/js/panels/gl/fan-vat.js)'s figure, the street's body with a sculpted
  head and a face of flat triangles (eyes, brows, lips, a mouth that opens when he shouts), his clips
  baked into one texture, a column a vertex and a row a frame, which the vertex shader (`FAN_GLSL`)
  plays by how loud his side is. Sat, he sits one of four ways, claps in his seat for a little noise
  from his side, and puts his hands on his head for the other side's; past his threshold he gets up
  through a baked rise and cheers one of four ways (arms up, clapping, a fist, shouting through his
  hands), or whirls a rally towel on a final. His build, sex, hair, cap, beard and glasses are all
  off his seat's hash. A fan big on the screen is drawn at the near level (about 2,100 triangles, at
  most `NEAR_MAX` of them), the rest at the far one (about 740), and under 9 px as a card. A play's cheer
  (spectacle.js `cheerOf`) says whose fans, how loud and how long: a home run brings its side up
  off the bat, a run, a double play, a great catch or a strikeout ending a half as it lands. Each
  side's roar rises, holds and falls away (`createRoar`, a pure function of time), and each fan
  gets up once it passes his own threshold, hashed from his seat, so a big play brings a whole
  stand up and a small one a few; up, he bounces and sways on his own beat. Most fans are the home
  side's, more of the visitors' up the third-base line by their dugout. With reduced motion they
  still stand, without the bouncing;
- the infield keeps the game (Phase 4d, [diamond/marks.js](../client/game/js/panels/diamond/marks.js)):
  every pitch leaves the pitcher's stride where his front foot lands and the hitter's back foot
  dug in, and every slide and dive its scar, said by the director as they're made (`'mark'`). The
  park paints them on its own copy of the infield canvas ([diamond/dirt.js](../client/game/js/panels/diamond/dirt.js)
  `paintMark`, only where there's dirt, `onDirt`) and uploads only the rect each one touches
  (gl/ballpark.js `markDirt`). A payload from another game, or an earlier inning, starts a fresh
  infield (`resetDirt`);
- between at-bats (Phase 4d, [diamond/between.js](../client/game/js/panels/diamond/between.js)):
  once a play's landed, the view asks the director for the dead time till the next payload's due
  (`planBetween`, from the payload's `hold`). The field walks back to its places, the pitcher
  rubs up the ball off the back of the mound, a man who's out goes off to his dugout, and the
  cameras go round the park (wide, the on-deck circle, the pitcher, a stand of fans) once any
  replay's done. The gap runs as long as the booth talks (up to a minute and a half at the slowest
  clock), so they go on round: a cutaway every 5.5 to 10.5 s of the wide shot, the on-deck hitter
  swinging again, the city, the crowd, the pitcher rubbing up the ball again, the plate from centre
  field and from the first-base well, and a man on base where there is one, dealt in a seeded
  order so nothing comes round again until everything has and nothing comes twice running. The
  on-deck hitter takes practice swings through every at-bat. Frames run through the dead time; a
  payload with no `hold` gets none;
- the sky on Coldwater's clock (Phase 4e, [diamond/sky.js](../client/game/js/panels/diamond/sky.js)):
  each payload's `clock` sets the park's light. Deadball airs from 18:00, so a game starts as the
  sun goes down, the horizon warm in the west over left field and cooler away from it, plays
  through the blue hour with the city's windows and lamps coming on, and is in full night by about
  20:00, when the park is the night it was tuned at. The colours are Coldwater's sky by the hour,
  the same keyframes the windshield blends ([client/shared/sky-keys.js](../client/shared/sky-keys.js)),
  and the night sky carries the city's own glow from the venue's art (`city.glow`). A payload with
  no `clock` is at night;
- the park's own weather (Phase 4e, [diamond/weather.js](../client/game/js/panels/diamond/weather.js)):
  each payload's `wx` sets it. Cloud takes the stars and lights its underside with the city's glow,
  the haze thickens, the city dims through it, rain wets the field (the dirt darker, with puddles
  that catch the floods), rain, sleet, snow and ash fall in the air every camera looks through
  ([gl/weather.js](../client/game/js/panels/gl/weather.js)), acid rain falls green, and a
  thunderstorm, a storm or an ion storm puts bolts out past the outfield over the skyline, each
  flashing the sky once. The bolts are a function of the world's clock, so every TV strikes the
  same one at the same moment. With reduced motion the lightning doesn't flash;
- the city's own lights (Phase 4e, [gl/citylights.js](../client/game/js/panels/gl/citylights.js)):
  every building round the park is lit as its model is in the flight sim, from a bake of the
  models' lights beside their shapes ([client/shared/building-lights.js](../client/shared/building-lights.js),
  `npm run shapes:bake`): its lamps and beacons, its neon runs and edges, its searchlights sweeping
  the sky and the smoke and steam off its stacks. They come on at dusk before the windows, dim
  through bad weather, and a building with beacons of its own gets none of the city's. The
  renderer's `quality.city` drops the smoke at 1 and the searchlights too at 0;
- the streets round the park (Phase 4e, [diamond/streets.js](../client/game/js/panels/diamond/streets.js),
  [gl/streetlife.js](../client/game/js/panels/gl/streetlife.js)): cars parked at the kerbs near
  the park, cars going by with their lamps on and about a thousand people walking in to the
  gates, thickest across the plaza to the main gate. Where each one is is a function of the
  world's clock, so every TV has the same street. Before a game's first pitch the view opens on
  the street camera: the main gate from the crossing outside it, with the crowd going in (the
  wide shot over the outfield when the first payload's lead is under 2.2 s);
- birds (Phase 4e, [gl/parkbirds.js](../client/game/js/panels/gl/parkbirds.js)): gulls wheeling over
  the outfield, white beneath in the floods' light, and at dusk a murmuration of starlings over
  the skyline toward the sunset, gone to roost by full dark. Neither flies in rain, snow or
  lightning;
- the crowd's camera flashes at night (Phase 4e, [gl/crowd.js](../client/game/js/panels/gl/crowd.js)
  `flashesAt`): a small hard point at a fan's face, a few a minute when the park's quiet and most
  seconds when it's loud, never more than two in a second, and none with reduced motion. The
  renderer's `quality.birds` and `quality.flashes` leave out the birds and the flashes;
- the grounds crew (Phase 4d, [diamond/crew.js](../client/game/js/panels/diamond/crew.js)): in the
  middle of the fifth, when the break holds 84 s or more (cast.js `crewDue`), four of them in
  work clothes drag the infield, two to a mat and the pairs side by side, in from foul ground
  beyond third, round the skirt past second base and off beyond first. Behind each mat the dirt
  goes back to as it was painted (gl/ballpark.js `smoothDirt`), so the game's marks there are
  gone. The infielders wait by their dugout till the mats are off the dirt; the pitcher warms up
  meanwhile. The leaders' table comes down a few seconds into the drag and a camera in a well
  across the field follows the crew round, from first base's side and then third's; with reduced
  motion it holds still where they'll walk through;
- replays (Phase 4b, [diamond/replay.js](../client/game/js/panels/diamond/replay.js)): a walk-off,
  a home run, a triple or double play, a catch that took a dive, a slide or a leap, a triple and a
  call at first closer than 0.15 s are shown again in slow motion. So are every stolen base, a
  pickoff and a man who came all the way round from first: a steal and a man round from first are
  replays about a man (`focus`, his slot), on a camera that rides along with his run
  (`runnerShot`), with his touch on the bag or the plate as the moment, so the comic replay freezes
  on his slide and not on the tag (`momentAt`). Staging is a pure function of
  the payload, so the play is staged again in a world of its own (`stageReplay`), stepped to just
  before its moment and played at 0.4 of its speed from a second camera, at most 3.4 s of play,
  silent, under a REPLAY bug beside the score; the live world carries on behind it and a cut its
  director makes meanwhile waits. It starts 1.8 s after the landing, or once the fireworks are out
  after a walk-off, or after a home run once the batter's round the bags and off the plate, and
  only when it ends a second before the next payload's due (a payload's `hold`; one without gets
  none), so a home run on a short hold keeps its trot and goes without. A home run that went just
  over a fielder leaping at the wall is seen again from beside him there. With reduced
  motion it's a still of the moment for 3.2 s. The live text says "Replay" with the play;
- the arcade graphics (Phase 1d), a canvas over the picture drawn by
  [diamond/hud.js](../client/game/js/panels/diamond/hud.js) in the client's display faces: the
  score with the bases, the count as lamps, the pitch speed and type, and in the batting view the
  zone over the plate with the last pitch marked. As each man comes up a matchup card shows his
  number and season line against the pitcher's, with VS on a starburst; a steal shows its card and
  its clocks; the cards the broadcast throws (home run, walk-off, double play and the rest) are
  splash words, and so is every play that earns one on its own (spectacle.js `splashOf`): strike
  three, ball four, a hit batsman, a triple, an error, a catch at the wall or one that robs a home
  run, a diving or sliding catch, one over the rail, a diving stop, a barehanded play, a pickoff,
  a wild pitch and a passed ball; and each half-inning break is a high-score table of the leaders, one race at a
  time, over the live picture. The final dresses it all in gold. The HTML score bug and cards
  are gone; the score is written out for a screen reader instead. The words, the colours and the
  station's bug come from a theme (tv.js passes the station's name), so `hud.js` names no league;
- the city round the park (Phase 1e), a set composed for television: the park is full size and the
  map's park is three tiles by three, so what the cameras see past the walls is the map's
  buildings laid out again round it. [client/shared/city-set.js](../client/shared/city-set.js)
  stands the park in a superblock with a paved plaza, runs streets every third tile out from it,
  puts the set's edges on the map's Curtain and shore, gives each building the free plot nearest
  its true bearing from home plate (a pier stays on the water), and fills the rest in the
  quarter's style. [gl/cityscape.js](../client/game/js/panels/gl/cityscape.js) builds it from
  the buildings' baked shapes at the flight sim's size (`buildingScale` in
  [skyline-scale.js](../client/shared/skyline-scale.js), which the windshield now reads too):
  facades shaded from bays and storeys with lit windows, streets from each road tile's arms,
  cobra-head sodium lamps with pools of light, beacons on the tall roofs, the Curtain in
  `curtain.js`'s own look, red rock past the walls and the bay past the shore. The park has its
  outside too: a brick wall along its outline with a lit arcade, the club level's windows and
  the steel tier, flags along the grandstand, and the venue's `name` lit over the main gate.
  The towers reach the city through a narrower beam, so the field stays the brightest thing in
  the picture.

**How the venue reaches a viewer.** Like the clubs, it never rides a payload. A game's first
payload (and a late tuner's catch-up) carries `venueRev`, a short stamp of the venue as the
server would send it. A client without that revision sends `tv_venue` once
([venue.js](../client/game/js/panels/venue.js)), and the plugin answers with `{ type:
'tv_venue', sport, rev, venue }`: the content's venue (`site`, the city's art direction in
`city`, `name`) with `skyline`, built from the in-memory map by
[server/engine/skyline.js](../server/engine/skyline.js) over
[client/shared/skyline-manifest.js](../client/shared/skyline-manifest.js): the buildings
within 40 tiles of the site and the edges round it, a Curtain line or a shore per side. It's
about 18 KB, 5 KB gzipped, kept ten minutes on the server and in `localStorage`
(`thomas.venue.<sport>`) on the client. The cold open's flythrough reads the same building rows.

**The city's art direction** is `sports_pools.venue.city` on the Deadball row: `styles` maps a
building type to a facade style (glass, concrete, brick, ribbon, works, farm, stone, ruin,
chrome), and `quarters` are tile rectangles, first match wins, each with the style for its tall
and low buildings, `all` to dress a whole quarter alike (Old Coldwater's ruin), and the styles
and floors of its filler. `tallFloors` is where tall starts.

**The picture's quality.** [diamond/quality.js](../client/game/js/panels/diamond/quality.js) sets
what the park draws. A phone-class screen (a coarse pointer and a short side under 600 CSS pixels,
GLASS's own rule; `architect_gl_tier` set to `'full'` opts out, as it does for the windshield)
starts on the phone tier: one device pixel, no multisampling, shadows, occlusion or lens, three
fans in ten, none of the city's searchlights or smoke, only the spectacle's trails, and no birds or
camera flashes. Anything else starts on the full tier, and the view's governor takes it down a rung
each 1.2 s its frames average slower than 24 ms: the lens to 12 taps, the occlusion to quarter
size, two towers' shadows, three fans in five, no multisampling, the city without its smoke and the
spectacle with half its particles, then the resolution a step at a time down to one device pixel.
After 8 s of frames quicker than 18 ms it steps back up, and each time it comes back to a rung the
next return waits twice as long. It only counts frames that run back to back, so a hidden tab or
a rest between plays changes nothing. The players have no lower level yet. The sandbox takes
`?tier=`.

Frames run while an at-bat or a play on the bases plays and stop once everyone's at rest, so the
GPU idles between them. The count goes up as the director decides each pitch, and the booth's
held line and any card go up when the play lands (`onLand`): the umpire's call on a called third
strike, the ball in the mitt, the ball hitting the batter, or a ball put in play settled: the out
at first called, the catch made, a hit back in from the outfield with the batter on the bag; on
the bases, the base umpire's call, or every man on his bag after a pitch that got by. The booth
can talk over the pitches: a payload that rides a plate appearance's first line carries `lead`,
its line goes up at once and the at-bat starts under it, and the call comes later as a held line
with `call`, which waits for that play's landing if it's still in the air and goes up at once if
it's landed. A call still waiting when the next payload comes goes up as that one's staged, never
at its landing; the 2-D view does the same. Otherwise a held line
comes just before its payload; one that arrives while the
last play is still in the air (a hidden tab stops the frames) lands that play first, and a
timer lands a play whose frames have stopped. A changeover has nothing to land, so its line goes
up a beat in.
`scripts/shapes/ballpark-smoke.mjs` builds the park from the defaults and from a venue of its
own, holds every shot's matrices to its pinhole on three screen shapes, reads the board's lamps,
checks the fallback, fits each tower's shadow map to the shot, reads depth back through the
occlusion's constants, holds the lens sharp at its focus, builds every pose for both hands,
places a cast, holds every face pick steady and every cap, helmet and mask clear of the brow,
the ears and the eyes, keeps a runner's body from bag to bag, and lays the graphics out on the wall TV's, the tablet's and the
sandbox's screens with and without the tube glass: everything inside the frame, nothing under
6 px or cut short for the script's longest names, no panel over another, and checks the outer
wall faces out all round with the sign outside it. `scripts/shapes/cityscape-smoke.mjs`
composes the set from the content tree's skyline and builds the city: every building placed
and resolved to a shape, none inside the park, bearings held, the edges on tile lines, every
road tile drawn from its arms, nothing tall beside a street-level camera, and no region named
in the engine files. `scripts/shapes/anim-smoke.mjs` skins the players on the CPU with the
shader's own sum and holds every pose to the posed build's surface, the head vertex for vertex
and the hands on the bat; then it plays every clip, holding each frame to what a body can do,
the planted feet still (on the ground he started on, for a clip that travels), a travelling
clip's frame no faster than a sprint, the hands on the bat, the glove to the ball across the box
its catch covers and the ball leaving the hand at its fastest, and fails a stale `clips.js`.
`scripts/shapes/diamond-smoke.mjs` stages two sim v2 games at a short hold and a long one: every
pitch through the plate within 0.05 ft of its spot, every clip on its event as the ball arrives,
the mitt and the bat's barrel on the ball with both hands on the bat, the joints inside their
limits, each at-bat ending as the sim ended it, `onLand` on time inside the budget with the count
done by then. Every ball in play has each catch's clip on its catch with the glove on the ball
and the fielder inside his joints, each throw out of the thrower's hand, the call at first
agreeing with the ball and the batter, nobody moving faster than 52 ft/s outside a cut, the ball
above the grass and never faster than the hardest-hit ball, and the high camera keeping it in
frame. Every man on the bases goes over every bag on his way, is on his bag by the landing and
stands on it at the end, a man forced out gets there after the ball and one safe at a bag a throw
goes to gets there first, no two men come within 2.5 ft of each other, and the runs that cross
the plate are the play's, after ball four too; a runner's legs in the picture are the sim's
(play.js legsOf against speedOf). After a third out everyone ends by his own dugout and nobody
comes within 2 ft of anybody going off; at every changeover each man ends where he plays, nobody
moves faster than 52 ft/s, and every warm-up leaves the pitcher's hand and meets the catcher's
mitt. Every play on the bases in the game, and the first of each kind it hasn't got from the
games after it, has the delivery and the pop on the card's clocks (0.01 s), the throw out of the
hand and into the cover man's glove, the pitch in the mitt, the call agreeing with the slide and
the tag, the runner's hand or foot on the bag at his touch, a pitch that got by picked up where it
stopped, and at the end a man safe on his bag, the man who took the throw off it and no two men
within 2 ft; a third out on the bases (the game's, or the next games' first) takes everyone off
to his own dugout without a jump or two men within 2 ft. Every home run, ball hit hard and
walk-off (a home run and a walk-off borrowed from the next games when the game has none) has the
right tail, sparks and shells, every shell over the outfield with its sparks above the stands and
inside the wide shot's frame, never more than three shells in a second, the home-run camera
keeping the ball in its frame from inside the park, the cuts in order, and none of it with reduced
motion on. Every ball in play is staged again with reduced motion: every camera holds still and the
ball is in the frame of the still that's up as each flight ends. Every play that earns a replay
(and a triple, a walk-off that isn't a home run and a triple play from the next games) is staged
again in a world of its own and is the same play to a micron, with its moment in its camera's
frame. It feeds the view with a recording renderer to hold each line until its play
lands, a play on the bases among them with its steal card, and leaves out one at-bat that moves
the bags, as the booth does, to open the next on the cutaway because its bags differ from the
picture's; its live text says every pitch in order and the booth's line, says nothing with Play by
Play off, and its board has the leaders' table between innings; and a home run with room in its
hold plays its replay at 0.4 of the live clock with its bug up and its camera on, the live camera
back after, and with reduced motion holds a still of the moment instead. `gameday-smoke` checks the 2-D
view's live text the same way. The sandbox page takes
`?park=3d`, `?play=inplay` (balls in play only), `?play=bases` (the plays on the bases), `?shot=`, `?bug=`, `?po=1` (the final's
dressing), `?hud=0` (the picture alone), `?city=0`, `?hold=` (each line's hold in milliseconds,
35000 by default) and `?speed=` (0.25 for a slow look, 0 to stop the park's clock); its city comes from the flight sim's
baked world, so it can trail the live map by a bake. [tools/sandbox/deadball-shots.mjs](../tools/sandbox/deadball-shots.mjs)
takes the page headless and screenshots a slot's plays at the moments the director logs (each
pitch, the catch, the throw, the tag, the landing and after), so the picture can be checked with
nobody at the keyboard. The renderer's traps are in [glass-notes.md](reference/glass-notes.md#the-ballpark-glballparkjs).

**The city's towers.** A quarter in the venue's art direction (`venue.city.quarters`) can carry
`towers`: `share` of its filler plots, `from` and `to` feet out, `floors`, `styles` and `forms`. `composeSet`
marks those plots and [gl/cityscape.js](../client/game/js/panels/gl/cityscape.js) `tower` builds them. The
forms (`TOWER_FORMS` in [city-set.js](../client/shared/city-set.js)) are `setback`, `taper`, `twist`, `twin`,
`blade` and `bead`, each a silhouette the quarter already has, drawn as rings. They're set dressing:
no map tile stands behind one. A venue's `site.set` names the ground the broadcast's park fills, when
that's more than `site.block`, and the city is composed round it (`setSite`).

**The pitch camera.** The pitches are watched from behind the batter (`bat`) or, with the camera
button on the picture (`.gds-cam`), from behind the pitcher on the long lens from centre field
(`cf`). The choice is kept in this browser (`architect_deadball_cam`), and the sandbox takes
`?cam=cf`. The director asks for it each at-bat (`pitchShot`), and the strike zone is drawn from
either.

**The call at the crack.** Every ball in play's payload carries `contact` ({ text, by }), the
booth's line as it comes off the bat ("Smoked on the ground toward third!"), drawn on the server
from the `contact.*` pools ([bsm-format.md](bsm-format.md)). The Grandstand has the announcer say it
at the crack of the pitch that's put in play (the nth crack is the nth pitch the bat touched,
`crackPitch` in diamond/sound.js, since the director names a pitch only once it's decided), and his
line about how it ended waits for it. An infield pop-up is watched from behind the man under it
from its peak on: the high shot lost the field as it climbed, and it read as a ball leaving the park.

**The Curtain Call** (Deadball's one-game final) is dressed for it. The first payload's `season`
carries the final's name, both seeds and both line-ups, and the last payload's `end` carries the
champions and the game's most valuable player. The graphics go gold, with the seeds, the final's
name under the count and "Winner Takes the Season" across the foot. The park gets bunting on the
upper deck, pennants on the towers, the logo painted on the grass, a sold-out house and towels.
Before the first pitch the public address reads both line-ups a card a man, under searchlights, to
the organ's anthem. At the last out the frame holds, then CHAMPIONS!, the champions' card, the
trophy, confetti off the upper deck, fireworks over the outfield and the city, and the champions
piling on while the losers walk off. The city's own fireworks go up from the park's site as it's
crowned. The sandbox page plays any game as the final with `?po=1`. All of it is under Phase 5 in
[deadball-glass2.md](proposals/deadball-glass2.md#phases).

**The champions and the Memorial Cup** (as built). After the final line the booth talks over the
celebration: how they won the game (`worldseries.celebrate.game`, naming the man who put them ahead
for good and the night's best man), their season (`.season`, their record and seed) and a word for
the losers (`.loser`), Chip then Dusty. The last-out payload's hold runs through all of it, at least
`AFTER.champion` (40 s, [diamond/timing.js](../client/game/js/panels/diamond/timing.js)). In the park
([diamond/ceremony.js](../client/game/js/panels/diamond/ceremony.js) `planMob`) the pile gets up,
the bench and the coaches sprint out, the champions go round slapping hands (two rounds where
there's time) and then pack into one mass on the mound, bouncing (`celebrate_leap`,
`celebrate_pump`), while the shells keep going up in waves in the club's two colours
(spectacle.js `planChampion` `colours`, `until`). The cameras move (`mobShots`, the `party` shot in
camera.js, a track of eye, aim and lens): in low on the pile, round it on a steadicam, a jib craning up
off the mob, the shells, the crowd. Then the `worldseries.cup` line carries a payload of its own,
`phase: 'crown'` (its cup, the winner, both clubs, the score, `stars` and `mvp`; the champions in the
field, so the cast is theirs, cast.js `crownCast`). The Grandstand cuts to the Charles B. Hughson
Memorial Cup's card and the trophy's table beside the mound, the twelve champions round it in two arcs,
and each star (sports/baseball-narrator.js `cupStars`: the night's best man, the winners' pitcher, the
next best bat) walks up, lifts the Cup off the table (`cup_lift`), holds it up over his head
(`cup_hoist`) under ticker tape in the club's colours and their shells (spectacle.js `planCupShow`, the
`tape` kind), and puts it back (`cup_set`) for the next; his name goes up as he lifts it. The last keeps
it up while the team crowds round him, through the outro. The Cup rides his hands (`cupAt`, off his
wrists, eased off the table and back on; gl/ballpark.js `setCup` draws it, ballpark-mesh.js
`cupInto` builds it). The pacer, the park clock and the 2-D Gameday don't count the Cup's payload as a
play. A late tuner gets the dress and the card with it. With reduced motion every camera stands
still and there's no tape or shells. `final-smoke` holds all of it.

### Live from the venue, and the final's package (as built)

**The venue.** Each sport's row names where its games are played in `sports_pools.venue`: `name`,
`said` (what the booth calls it: "the Charles B. Hughson Coliseum", "Golden Goose Gardens"), `site`
(the tiles, the middle and a bearing), `city` (the art direction round it) and `finalOpen` (the
final's music and its key). Deadball's is the Coliseum; the CPhL's is the Gardens, where every
CPhL game is played. Both builders (`build-deadball.mjs`, `build-cluster-puck.mjs`) carry it
across a rebuild. ⚠ A hockey payload's `clock` is the game clock, so `gamedayOnAir` gives the
minute of the day to a ballgame's payloads only.

**Live from…** The first line after the title card, from the `live` pool (`worldseries.live` or
`cup.live` in a final), is "Live from {venue}!". It draws from a stream of its own (`xpick`), so no
other line the booth picks moved when it arrived. It carries:

- a gameday payload with `phase: 'arrive'` (the venue, the two clubs, a final's name, and on
  hockey the venue's stamp). The Grandstand flies in on it: `approachShot` in
  [diamond/camera.js](../client/game/js/panels/diamond/camera.js) comes in 1,250 ft out and 820 ft
  up, swings round the park's middle as it closes and drops, and lands on the street camera at the
  main gate after 12 s (`APPROACH`). Rinkside has no outside of its own, so
  [gl/approach.js](../client/game/js/panels/gl/approach.js) draws one on a canvas over the rink:
  the city composed round the Gardens' site as the Coliseum's is (`composeSet`, `buildCityscape`),
  the Gardens from its six tiles' own shapes under its floods, the goose lit gold on the highest
  roof, the sodium pools and the buildings' lamps; it comes down to the door's side and dissolves
  into the ice over its last 1.3 s (`FLY`), then lets its context go. Both letter the venue over
  the picture 1.5 s in (`.gds-arrive`, `.gdr-arrive`). With reduced motion there's no flight, only
  the name. The 2-D Gameday shows "LIVE FROM" on its idle board. Neither pacer counts the payload
  as a play.
- a `live` card, which a set without the sub-screen puts up full-screen. It lasts 15 s, and both
  pacers hold a line as long as its card, so the line after it (and its full-screen card) can't
  cover the fly-in before it lands.
- in a final, the final's open (`venue.finalOpen.song`), started as the line airs (`sayMusic`).

**The final's open.** [scripts/content/build-final-opens.mjs](../scripts/content/build-final-opens.mjs)
scores both, on instruments the network's themes already ship: the Curtain Call's on Deadball's
orchestra (`ksab7_curtaincall_open`, 120 bpm, D major lifting to E, 16 s), the Cup's on the CPhL's
FM band and its goal horn (`ksab7_cup_open`, 160 bpm, A♭, 15 s). Each is cut to the fly-in: a hit at
1.5 s as the name goes up, the network's call (5 5 5 1) over the city, ♭VI and ♭VII as the camera
comes down, and the landing chord at 12.0 s, the moment the shot lands. `tracker-smoke` holds the
hit and the landing to the two fly-ins' lengths. Run the script after editing a score; its
`--check` is a content gate.

**The final's package.** On the night of the final the table gives way to three pages about the
two clubs, built by [sports/final-package.js](../plugins/broadcast/sports/final-package.js) from
the season's fold and read out by the booth:

| Page | What it shows | What the booth reads (`cup.` / `worldseries.`) |
|---|---|---|
| tape | each club's home, founding year, seed, record, place, points or percentage, for and against, difference | `tape.club`, once a club |
| road | each club's last ten (W, L, and O for an overtime loss), that record, its streak, and the season series between the two with its scores | `road.club` once a club, then `series` (or `series.even`, `series.none`) |
| watch | the men to watch: the CPhL's top scorer, the man in net and the next scorer, with who's out injured; Deadball's best hitter in tonight's line-up, tonight's starter and the home-run man | `watch.club` (or `watch.club.one`) once a club, `watch.out` where anyone's missing |

The fold keeps every game's result for it (`results` in `broadcast.computeStandings`, about 120
a month, server-side only). The first line of each page carries its card (`kind: 'package'`);
tv.js draws it full-screen like the pregame open, in gold, with the booth along the bottom
(`_applyPackage`), and puts each page up on a sting in the open's key (`packageStingDef`, the
venue's `finalOpen.key`). The first play, or the matchup line's card, takes it down. The
`textgames` rung draws it in characters and the `log` rung gets it written out (`packageLines`).
The package draws from the venue line's stream, so the game's own lines are the ones they were.

### The Coldwater Cup on the night (as built)

The Cup final gets what the Curtain Call has, on the rink's own terms.

- **Gold.** Every Cup payload carries `cup: true`, and the rink puts `cup` on `.gdr-wrap`
  ([styles.css](../client/game/styles.css)): the header, strip, caption and lower third in gold leaf,
  "CPhL · COLDWATER CUP" on the badge, and the Cup's cards in a gold frame with a sheen across them.
- **The line-ups** (`type: 'anthem'`). After the matchup, the booth's `cup.anthem` line carries both
  clubs' five skaters and goalie. [rink/director.js](../client/game/js/panels/rink/director.js)
  `stageAnthem` stands each club on its own blue line facing the other, the officials at centre
  with the puck, and takes the house lights down (`W.show`, drawn in the arena's post pass in
  [gl/arena.js](../client/game/js/panels/gl/arena.js) as darkness with up to four soft spotlights).
  A spot finds each man in turn, visitors first; he takes two strides out, the camera goes in on
  him, and the view puts his number, name, position and club up in a lower third (`onIntro`). The
  readings share the line's hold (0.6 s to 2.4 s a man). The line has a 15 s `hockeycup` card so it
  holds long enough, and a set without the rink shows that card; the rink keeps it off its picture.
  The lights come back up as the next beat begins. Music: `ksab7_cup_anthem`.
- **The Cup** (`type: 'crown'`), the Coldwater Cup, which the booth also calls the Golden Goose Cup.
  After `cup.final`, the `cup.crown` line names the winner, the captain (the centre), the player of
  the final (goals, then assists, on the winning side) and `stars`, the three who lift it in turn
  (`cupStars` in [hockey-narrator.js](../plugins/broadcast/sports/hockey-narrator.js): the captain,
  the player of the final, the goalie). The booth then talks over the celebration off the venue's
  stream (`ctx.xpick`): how they won it (`cup.celebrate.game`, the goal that put them ahead for good
  and the player of the final's night), their season (`.season`, record and seed), the handshake
  line (`.loser`), and each lift (`cup.lift`, `cup.pass`); the colour man's ordinary sign-off is
  left out. `stageCrown` on its clock (`CROWN`): at the horn the champions fling their sticks and
  gloves and the goalie his mask, and pile on him in his crease while the losers go to their bench
  and their goalie slumps; from 8 s the mob comes out to centre hugging two by two; from 15 s the
  two clubs file past each other along the red line; at 24 s the referee carries the Cup out (the
  view puts up its card, `.gdr-cup`); from 29 s the three stars lift it in turn, 9 s each, under
  confetti in the club's colours and their pyro (`W.pyro` in
  [rink/sim.js](../client/game/js/panels/rink/sim.js): shells bursting under the roof and fountains
  off the boards, glowing `spark` points in [gl/arena.js](../client/game/js/panels/gl/arena.js)),
  each named in a lower third (`onLift`); then the last skates it round the sheet with his club
  strung out behind him, the pyro going off every 6.5 s. The camera works through its own framings
  as it goes (low on the pile, panning with the mob, wide along the line, close on each man as it
  goes up, the whole sheet for the pyro, with the lap). It runs until the next picture, through the
  outro. The view puts up a CHAMPIONS! card and then the player of the final's lower third. The trophy is
  `buildCup` in [gl/arena-mesh.js](../client/game/js/panels/gl/arena-mesh.js). Music:
  `ksab7_cup_champions` on `cup.final`, then `ksab7_cup_close` under the outro, all three scored in
  [build-final-opens.mjs](../scripts/content/build-final-opens.mjs). `rink-smoke` holds the Cup night.
- Only the GLASS 2 rink (gl/arena.js) draws the spotlights, the Cup and the confetti; the old 2-D
  `rink/render.js` stages the men but doesn't draw them.

`tools/sandbox/hockey-rink-test.html` opens on the Gardens' fly-in, and `view.holdFly(t)` holds it
on a moment; `deadball-park-test.html?park=3d` takes an `arrive` payload through `view.apply`.
`cityscape-smoke` flies both: the eye over the set and clear of every roof it passes, and the top
of the first frame on ground the set draws.

### The network's package (KSAB-7 Sports)

Both shows air on KSAB-TV, channel 7, and look and sound like one network's sports desk.

**The theme.** Deadball opens to KSAB-7 Sports' theme (`@theme ksab7_deadball_theme`), 34.5
seconds at 132 bpm for a brass section, strings, timpani, snare, bass drum, cymbals and a
glockenspiel. It's built on the park organist's one song (`DIRGE` in
[deadball-sfx.js](../client/shared/deadball-sfx.js)): bar 1 is the organ alone playing its first
three notes in D major, the orchestra comes in under the third, and the theme from there is that
song, the horns first and the trumpets an octave up, with its third bar kept in the minor so it
lands as ♭VI, ♭VII, I. A canon on its opening call lifts it a tone into E for the last statement.
The score is [scripts/content/build-ksab-theme.mjs](../scripts/content/build-ksab-theme.mjs),
written as notes and bar lines it checks, and it writes the song and the fourteen
`aud_inst_orch_*` instruments; run it after editing the score (`--check` fails when the files are
behind). Long notes use a step's `len` and the instruments are layered
([amp-format.md](amp-format.md#channel--step-shape)). `node scripts/audio/song-render.mjs
ksab7_deadball_theme --wav theme.wav` renders it to listen to. The card holds for the theme and
the sports pacer counts the card for that long (`holdOf` reads `nodeHoldMs`), so the game still
fills its slot.

**From the open to the park.** The 3-D park's lit shader is about 66k characters, and through
Chrome's Direct3D compiler it takes about 35 seconds with a cold shader cache. Until 2026-11-13 the
park asked for its link status as it was built, on the first line after the card, so the page froze
for that long and the theme's tracker, which schedules a tenth of a second ahead on the main thread,
stalled with it. Three things fix it. A sports title card carries `warm` (the sport), and the walker
sends it to watchers as a `warm` overlay that draws nothing; on the visual rung tv.js loads the
game's views and calls `warmGrandstand`, which compiles the park's programs in a throwaway context
and bakes the fans in a worker (`gl/fan-vat-worker.js`, `fanBakeAsync`) while the theme plays;
until the bake is back every fan is drawn as a card. The view
itself never builds on a cold compile: it puts its shell up, starts the programs on its own canvas
(`prepareBallpark`) and builds the park only once they've finished, polling meanwhile, with
"Waiting for the first pitch" over the picture. And each renderer prewarms only its own scene's
programs (`declareProgram(..., { scenes })` in `gl/programs.js`), so the park no longer compiles
the room's figure or the rink's shaders. Measured on Direct3D 11 with the cache cleared: the page
used to freeze 30 to 34 seconds at the hand-off; now the page never stops during the theme, and
the park is up about 3 seconds after the card, with one block of about a second as it's built.

**The holding picture (as built).** On a TV the gap before a game's first play isn't a loading
screen: it's the broadcast already on air
([tv-hold.js](../client/game/js/panels/tv-hold.js), [tv-hold.css](../client/game/js/panels/tv-hold.css)).
A slow shot from high over a generic venue is painted on a canvas: the park from the blimp with its
light towers, two searchlights and the grounds crew dragging the infield, or the rink from the
rafters with the resurfacer doing its laps and the home club's crest at centre ice. Over it are the
station's tag, a LIVE tag, "Live from" the venue, a lower third with both clubs (crest, record,
place, and the score once the bug says the game's under way), the booth's last line, and the last
league table crawling along the bottom. A low crowd bed (`crowd_park` or `crowd_arena`, on the
`tv_fx` bus) plays under it.
- Every TV surface gets it, because they all open a game through `_gamedayViewFor` in tv.js: the
  popup, the tablet's TV app and a set on a room's wall. A stands seat or a box suite mounts its
  view directly, so it never gets it; there you're at the game.
- tv.js puts it up when the Gameday box opens on a fresh view, then passes the view
  `{ holding: true, onLive }`. With `holding` the views don't show their own "Waiting for the drop"
  or "Waiting for the first pitch" veils. A view calls `onLive` on each payload it lands (and the
  Grandstand on its 2-D fallback too), and the picture fades and goes. A view that never calls it
  (the 2-D Gameday) has no `tellsLive` on its API, so tv.js takes the picture down after that view's
  first `apply`. A parked view woken for its sport's next game doesn't get it again.
- Everything on it is something the set already holds: the arrival's `venue`, the score-bug, the
  pregame open's records (only if they're for this game) and the last table from the open or a
  standings bug.
- The wall set paints the page with page-paint.js, which has no transforms or shadows. So the shot
  and its drift are on the canvas, and nothing in the graphics needs a shadow or a rotation to be
  read. With motion off the shot is one still frame and the crawl stands still.

**The hockey theme.** Cluster Puck opens to the network's theme for the CPhL (`@theme
ksab7_cphl_theme`), 25.6 seconds at 150 bpm, so a row is a tenth of a second. It's FM, like the
rink ([systems-hockey-sound.md](systems-hockey-sound.md)): brass, a slap bass, a power chord, an
arena organ, a bell running sixteenths and a kit, the eleven `aud_inst_fm_*` instruments, with the
orchestra's timpani and cymbals under them. It takes the network's call from Deadball's theme
(5 5 5 1, here in A♭) and its ending (♭VI, ♭VII, I), and its tune rises a fourth the way the call
does, first in F minor and then in A♭. The goal horn is A♭3, so the horn is the tonic: it sounds
with the lamp in the CPhL's own open, and under the last chord, where the band stops and leaves it
on its own before the button. The score is
[scripts/content/build-cphl-theme.mjs](../scripts/content/build-cphl-theme.mjs), in Deadball's
format, with a fader on each part so the mix is one number a channel. Every FM carrier is a sine
and no ratio is 1 or 0.5, which would put a wandering DC offset in the note. Its levels sit with
Deadball's (a peak of about 1.3 before the master limiter, the tune in A♭ around -14 dBFS), with
less of its energy under 150 Hz: 15% to Deadball's 20%. Chromium's own render agrees with
`song-render.mjs` within 0.6 dB a bar, but where every drum strikes on one sample it peaked about
0.1 higher, which is why the last chord's drums are softer than the button's.
`node scripts/audio/song-render.mjs ksab7_cphl_theme --wav theme.wav` renders it.

**The opens.** [scripts/content/build-ksab-opens.mjs](../scripts/content/build-ksab-opens.mjs)
writes both title cards into their scripts' `::asset` blocks and their `media_graphics` rows.
Deadball's (`bb_deadball_title`) is cut to the theme: the park dark under the organ, every light
tower on with the orchestra's first chord, the network's mark on the brass call, DEAD and BALL on
the horns' first and third notes, the lower third (LIVE, the Charles B. Hughson Coliseum, Chip
Vega) with the trumpets, the ball alight for the lift, gold and fireworks on the key change, a
punch on each kick, a stamp on the last note. Cluster Puck keeps its own four-second open, and its
theme was written to it: the first hit as the CPhL's mark lands, the horn with the lamp. The
network's part is a block laid over the drawing between `ksab7:begin` and `ksab7:end` markers and
cut to the rest of the theme: the room red with the lamp, the screen dimmed for the call with the
network's mark slammed into the middle and sent to its corner as the tune starts, LIVE on the
call's last note, light across the wordmark on each phrase, the letters flaring on the organ's
stabs and the kicks, the rule filling with the organ's climb, spotlights and the crowd's camera
flashes for the tune in A♭, and the lamp on every beat of the last bar. A block at the end of the
drawing can only lay things over it, never move it. Both are CSS animation inside the SVG, so the style is the page's: classes and keyframes are prefixed
`k7d-` and `k7h-`, and both stop on their last frame for reduced motion
(`prefers-reduced-motion` or `[data-motion="off"]`). Their faces are the client's own, loaded from
`/shared/fonts/` under `K7` family names. Don't run `build-cluster-puck.mjs` to ship the hockey
card: its rows have drifted from `hockey.bsm` and it would put the Sunday game back to Tuesday
and Thursday.

**On the set.** tv.js builds the network's tag from the tuned channel, never from a name in the
client: the station's call letters and its number (`_networkLabel()`: KSAB-TV on 7 is KSAB 7) over
SPORTS. The score bug wears it as a header, with the CPhL's mark beside it on a hockey night, and
under it a colour chip for each club (its own colour once the club set has arrived, otherwise
one its name always gives it), the leader's score lit, a score that just went up pulsing amber
once, and TOP and BOT as arrows. Every sports card goes up with the tag in its corner, the
ballgame's headlines are set in the network's display face, and a matchup card with no lockup of
its own writes the show's name as a chrome wordmark. The Grandstand's corner bug gets the same
label. A station with no name gets the bug as it was.

[tools/sandbox/ksab-sports-test.html](../tools/sandbox/ksab-sports-test.html) plays both opens
from their rows with their themes through the real engine, parks either on any frame
(`?t=21.9`, `?card=cphl`, `?motion=off`), and mounts the real set from `client/game/index.html`
with tv.js to show the bug and the cards. Serve the repo root. The gate is
[scripts/audio/tracker-smoke.mjs](../scripts/audio/tracker-smoke.mjs): held notes, layered
instruments and play-once on the live player, each theme's files against its script, no FM ratio
of 1 or 0.5 in either, and every timeline in each open against its theme's length.

### The desk and the stage (as built)

Two people at KSAB5's desk open a game, take its break and close it, as 3-D sequences made in the [Broadcast Studio](../tools/broadcast-studio/README.md). A show's entry (a `media_graphics` row of type `show`) names its cast and which sequence plays at which moment, and the narrators call `ctx.desk(moment, facts, bug)` at `open`, `break` and `close`. Both leagues' entries are on air, and a segment plays as part of the game on the visual rung. Any text show can also be watched on its set behind the TV's **3D** button (`tv_stage`, client `tv-stage.js`), the same button that opens a game's 3-D view while one is on. See [proposals/broadcast-3d.md](proposals/broadcast-3d.md#0-the-first-version-as-built).

⚠ A desk line carries its `desk` overlay as a `graphic`, never a `gameday` payload. A gameday payload ends the hockey pacer's break run and restarts its cues.

A segment is performed: its lines go out only while everybody cast is standing in the set's room (`deskStaffed`), and otherwise none of them airs, text included. The desk's cast are on no playlist row's staff, so the studio lookup answers for them from their show (`castStage` in sequences.js: the room of the set their show's sequences use), and the next-shift lookup has them on while a slate has a game on. Without that, `CHECK_WORK` found no studio and sent them home while the schedule checker had them on shift, and no desk segment of either sport ever aired.

### The booth on camera (as built)

Each sport's two callers are on camera too, in their ground's press box: Chip Vega and Dusty Merriman in the Coliseum's (`set_hughson_booth`), Tug Brennan and Rennie Gault on the Gardens' gantry (`set_slush_booth`). Each set is a desk with two microphones in front of the glass, and the glass is a video wall showing the game's own picture (the sequences' `wall: 'feed'`). The words are in [booth/deadball.mjs](../scripts/content/booth/deadball.mjs) and [booth/clusterpuck.mjs](../scripts/content/booth/clusterpuck.mjs), and [build-booth-shows.mjs](../scripts/content/build-booth-shows.mjs) writes the eight sequences from them. A beat can hold a whole conversation (`say.talk`), one picked from several, and the sequences are `clear`: every graphic goes in the part of the picture nobody's in, and the shot is moved to make room for it. The gate fails a graphic over a person. They're the same show entries as the desk's, with four more moments, and the narrators call them through the same `ctx.desk`.

The two booths look nothing alike. The Coliseum's is walnut panelling, brass and a gold DEADBALL sign over the glass, with an old set in the corner; the Gardens' is steel, bare bulbs on the joists, a curved desk, a bank of screens and a blue CLUSTER PUCK sign. Each set names its own graphics with `graphics` (`deco` for the Coliseum: cream cards and gold double rules; `ice` for the Gardens: slanted bars with a white edge), and the brand's colour is the accent. `lookGfx` in sequence-player.js tags the graphics layer, and the looks are in sequence-gfx.css; a set with no `graphics` keeps the house look. Between the fact beats the two callers talk to each other: beats named `t_*` are the back-and-forth, carry the same `if` as the facts they talk about, and the sign-off is always last.

The moments:

- **`booth_open`**: after the desk's open, which throws to them. Who they are, the records, a man to watch, the starter or the goalies.
- **`booth_break`**: before the desk's break at the same moment, the stretch or each intermission. In Cluster Puck it's the period in review, the whole of it on camera: the score, every goal of the period with its replay, the shots, the penalties, the fights, who got hurt with the hit that did it, and over to the desk. The rink is in the window behind them all the way through (the sequence's `wall`), so the Zamboni is at work over their shoulders, and a goal's or an injury's beat puts its replay on a monitor beside whoever's talking. When it airs, the narrator's plain read-back (`intermission.summary`, `.goal`, `.stats`, `.casualties` and the colour after them) is left out, since the segment said it; the pacer leaves its silence after the segment (`paceCalls`), so the recap goes on camera at the horn and the break stays `BREAK_MS`. Deadball's has the park in the window and no replays.
- **`booth_cut`**: now and then, straight after a big play, in place of the booth's after-talk. `boothCuts` in [sports/facts.js](../plugins/broadcast/sports/facts.js) lists every moment in a game worth it (a hat trick, a man killed, a fight, a goal in the third that ties it or puts a side ahead; a grand slam, or a play from the 7th to the 9th that ties it or puts a side ahead), never the play that ends the game. `pickBoothCut` takes one at most, each kind on its sport's odds (`BOOTH_CUT_ODDS`), off a stream of its own (`0xb0c7`), so about one hockey game in four has a cut and one ballgame in seven. The cut's facts (`cutFacts`) are `cut` (the kind), `cutMan`, `cutLoser` (a fight), `cutTied` and `cutPlay`, and its sequence's beats are conditioned on `cut`.
- **`booth_end`**: straight after the final call, before the desk's close: how it was decided. The end facts are `decider` (the goal or play that put the winner ahead for good, with `periodSaid` or `inning` and `play`), `endedIn` (`regulation`, `overtime` or `a shootout`; `nine` or `12 innings`), `soWinner` and `soScore`, `walkoff`, and `comebackFrom` and `comebackSaid` when the winner had been behind. In hockey it stands in for the colour man's last word (`colour.final`), which still airs if no segment does. A final has the champions' celebration instead, where the booth already says how they won it. Cluster Puck's is the game in review: every goal of the night with its replay, the shots and the game's counts in a table, the three stars, then how it was decided and the sign-off.

**The replays** come off the rink's reel (`keepReel`/`rollReel` in [rink/director.js](../client/game/js/panels/rink/director.js)): a clip of every goal, and of each hit that put a man down (the foul kept for the run-back, filed under his injury), kept for the night under the payload's period and clock, twenty at most. The facts give each goal and injury row the same key as `reel` (`'2nd|13:48'`), the beat rolls it (`roll: '{reel}'`), and the TV desk asks the rink to play it in the feed (tv.js `_handleDesk`). A viewer who tuned in after the goal has no clip of it, and the box shows the Zamboni instead.

The callers aren't NPCs. The show casts them as tokens (`pbp: '{announcer}'`, `col: '{analyst}'`), named from the script's `@announcer` and `@analyst`, and the set's `looks` dresses them by name. The booth sets have no `zone`, so the real press boxes stay the rooms they are and the segment needs nobody standing anywhere. `deskNow` returns whether a segment aired. The Studio previews every moment from a simulated game (`momentFacts`, which adds a cut's facts at `booth_cut`), and the gate tries a cut at every moment a sample game offers one.

### An advert inside a show (as built)

A script can write its own adverts between `COMMERCIAL_BREAK` and `RETURN_FROM_BREAK`, as You're Not Gonna Believe This Shit does. On the TV's 3-D stage such an advert plays on its own set:

- **The logo card opens it.** A set whose `cards` lists a title card's `graphic_id` takes over when that card airs (`breakSetFor` in [sequences.js](../plugins/broadcast/sequences.js)). The server keeps it on the blackboard as `breakSet` and sends every viewer the new stage as a `stage` overlay riding the card's line.
- **A `DISSOLVE` moves it on.** The set's `dissolve` names the next scene. The Just Meats advert goes kitchen, dream, kitchen cleaned up (`set_neil_ad_meats_*`).
- **`RETURN_FROM_BREAK` brings the show back** to its own set and cast. A new programme clears `breakSet` too.
- **The advert has its own people.** The set's `extras` are an NPC by id, with `figure` laid over his own look, or a name, sex and figure. They fill every mark, so the show's own cast talking over the advert are heard and not seen.

The pieces a set "on location" uses (sky, sea and hills, trees and palms, the swings, the Harley, the roadster, the coast road, the beach, the kitchen) are in [gl/set-location.js](../client/game/js/panels/gl/set-location.js).

The stage asks for its set when the programme's name changes, a tick before the graph marks itself active, so `stageFor` finds the item on air by its name until then. Before that fix the stage drew the studio room's default set for the whole programme.

### Sim v2

`simGameV2` in [sports/baseball.js](../plugins/broadcast/sports/baseball.js) adds the plays v1
never had: errors, hit batters, steals and caught stealing, pickoffs and the throw over a runner
beats back, double steals, wild pitches and passed balls. Per team a game it comes to about 0.9
steal tries (68% safe), 0.4 errors, 0.4 hit batters, 0.2 wild pitches and 0.05 passed balls,
measured over 3,000 games, and scoring stays within 1% of v1, because an error comes out of the
single's share of the at-bat table and a hit batter out of the walk's.

- **It's v1's game with named runners.** Every draw v1 makes, v2 makes in the same order from
  the same stream, and every new decision draws from a stream seeded from the game's seed, so
  with its new plays off (`SIM_V2_OFF`) a v2 game is the v1 game play for play. Regress checks
  that over 300 games. The one other change: the home nine start one name further into the
  shuffled pool, because in v1 the home leadoff man shares the away pitcher's name.
- **A runner's legs, a catcher's arm and a pitcher's quickness** come from their names, as
  handedness does, and decide steals. The catcher is the seventh lineup slot
  (`LINEUP_POSITIONS`).
- **The beats.** An at-bat carries `runs` (scored on the play), `runners` (the names on the bags
  after it) and `moves` with names, and `rbi` is the true RBI: none on an error or a double play.
  Two kinds are new, `hitbypitch` and `error` (with `fielder` and `errorType`). A play on the
  bases is a beat of type `run` with `runner` and `base`; one that makes the third out ends the
  half with the batter still up, and he leads off the next inning.
- **The payloads.** A play on the bases is a `phase: 'run'` payload with its moves and no
  pitches, an at-bat passes the sim's moves through, and the line counts errors (`eAway`,
  `eHome`) for the 2-D view's E column. A v1 game's payloads are byte for byte what they were.
- **The booth.** The new plays have pools of their own (see
  [bsm-format.md](bsm-format.md)), and the tokens `{runner}`, `{base}` and `{fielder}` come from
  the sport's `playTokens`. A throw over is colour; everything else on the bases is called.
- **The hitting race.** A hit batter is a plate appearance and no at-bat; an error is an at-bat
  with no hit.
- **The steals and the pitchers.** The same walk over the beats (`foldGame` in `baseball.js`)
  counts each man's steals and caught stealings, and each pitcher's wins, losses, outs, earned
  runs and strikeouts. On a double steal with a man thrown out nobody is credited with a steal.
  Each side's pitcher goes the distance, so the winning side's takes the win. A run is unearned
  when it scores on an error or a passed ball, when the man scoring reached on an error, or when
  the errors, counted as outs, would already have ended the inning. The `standings` command and
  the tablet's Sports app show the steals and strikeout races.

**The switch.** A game that has aired must replay as it aired, so v2 plays from a slot the
server records once, not from a slot written into content: the slot comes from the in-game clock,
which lives in the database and staff can skip, so nothing outside the server could check one.
`@sim 2` in `baseball.bsm` compiles to `sports_pools.sim.version`. The heartbeat
(`recordSimSwitches`) sees it and writes `{ from }` to the world flag `sports_sim_v2:baseball`:
the first slot of the next in-game day, which is in the future when it's written. A script that
stops asking gets `until`, the same way. `sportsGameForSlot` reads the record (loaded at startup,
before any game is simulated) through `simVersionFor` and plays the slot's version. A version
that has played and ended can't be switched back on; one switched off before its first slot can.
world_flags is runtime state, so a deploy never rewrites the record. Hockey has a v2 of its own
(the reprint, in [Hockey specifics](#hockey-specifics-as-built)) and its own record,
`sports_sim_v2:hockey`; a sport module opts in with `simVersions: [1, 2]`. Each version past 1 has
its own record (`sports_sim_v3:hockey` for v3), and a slot plays the highest version whose window
it falls in.

### The sport registry

`SPORTS = { baseball, hockey }` in [plugins/broadcast/index.js](../plugins/broadcast/index.js),
each entry a module under [plugins/broadcast/sports/](../plugins/broadcast/sports/). A
module is **pure and seeded**: `simGame(matchup, players, rand)` with the same three
arguments returns the same game forever, on every server and every TV, writing nothing.
`matchup.teams` carries the whole club list, because a sport whose rosters belong to the
league can't derive them from two names.

| Export | What it is |
| --- | --- |
| `simGame` | the sim; returns `{ away, home, awayScore, homeScore, beats, … }` |
| `playDesc(beat)` | neutral factual label for the play card (distinct from the announcer's line) |
| `synthDetail(seed, kind, side)` | cosmetic keyframes for the sub-screen (pitches / possession) |
| `season` | how a game folds into a league table — see below |
| `narrate(ctx)` | **optional.** Its presence is what hands this sport the middle of the broadcast |
| `defaultNames`, `section`, `ordinal` | naming/labelling |

### The `narrate` seam

`assembleSportsGraph()` keeps everything sport-agnostic — the node chain, `say`/`pick`,
the recap reel, the pacing, the graph — and hands the middle to `sportMod.narrate(ctx)`
when the module exports one. **Baseball has no `narrate`**, so its body (halves, bases,
RBI, extra innings) runs on the original path, the seam's `else`. Since 2026-11-03 that body
lives in [sports/baseball-narrator.js](../plugins/broadcast/sports/baseball-narrator.js)
(`narrateBaseball(c)`), a pure module, so a gate can narrate a real game without importing
`index.js`, which loads the plugin's state from the database as it's imported
(scripts/shapes/parkclock-smoke.mjs). It was moved whole and its output is byte-identical. A
third sport touches `index.js` nowhere but the registry.

`ctx` supplies `{ script, game, gs, slot, ws, announcer, pools, nrng, sport, add, say,
pick, abbr, recordOf, standings, lastId }`. `recordOf` is **bound to that sport's table**
so a narrator cannot read the other league's records.

### Hockey specifics (as built)

- **The atomic beat is a scoring chance**, not an at-bat: ~34/game at ~10–11% conversion,
  landing on **~6.4 goals on ~64 shots**.
- **Violence has consequences.** An injured man is *not replaced* — his side finishes
  short. A fight loser serves five and the **winner's** team gets the power play.
- **Sudden death is literal**: overtime ends on the first goal *or* the first fatality,
  then a shootout. **Never a tie.**
- **Faceoffs are real beats at the nine real dots.** Centre ice **only** after a goal or
  to start a period; the offending team's end after a penalty; the defending end after a
  frozen puck or an injury; neutral zone after a fight or scrum. The dot alone tells a
  reader what just happened, which is why it is simulated rather than sprinkled.
- **A man belongs to one club.** `rosterFor(team, teams, players)` deals each club a
  stable, disjoint six by sorting the league and shuffling the pool with a fixed seed —
  a pure function of the *league*, not the game, stored nowhere. The pool must hold at
  least `clubs × 6` names (regress asserts it); below that it degrades to sharing men.
- **Clubs differ.** `clubProfile(name, identity)` derives shooting / goaltending /
  discipline / violence from the club NAME, then **nudges by keyword** — a club called
  the Goons cannot come out as the league's gentlest side because its name hashed low.
  Its colour pair comes from the club's authored identity (below), or from the name's
  hash for a club nobody has dressed.
  Measured over 480 games: the most-penalised club takes ~341 to the least's ~121, with
  goals/game holding at ~6.4.
- **Every club has exactly one rival**, `rivalOf(team, teams)`, derived from the league
  (sort → seeded shuffle → pair adjacent) so nothing is authored and a new club arrives
  with a rival. A rivalry is **not a caption**: fights and boards run ×1.7 and penalties
  ×1.45, which measures out at **7.9 penalties and 2.1 fights** a night against 6.4 and
  1.4 normally. It's highlighted everywhere it's true — its own intro/matchup pools, a
  red `hockeyrivalry` pre-game card, and a persistent chip on both the score bug and the
  rink header, so someone joining in the second period can see why the penalty count
  looks like that.
- **One barn.** Every CPhL game is played at the league's own barn, Golden Goose Gardens
  (`sports_pools.venue` on the row, [proposals/slush-fund.md](proposals/slush-fund.md)), which
  the general `chatter` pool describes. The "home" club has the home bench and most of the
  crowd. Half the booth's colour is about one of tonight's two clubs: its people, its end of the
  building, where it comes in from, from `chatter.<first word of the club>` (the District 9
  Goons' is `chatter.district` and the St Garneau Guillotines' is `chatter.st`), falling back
  to the general pool. The other half is the general pool, so the building and the league get
  heard. No club pool describes a barn of its own, and regress fails one that says "barn".
- **Every club's horn is its own.** The goal horn is seeded from a hash of the scoring
  club's name (`hornSeed` on the payload) through the soundset's existing `variant()`,
  so no per-club audio is authored and a club's horn sounds the same forever.
- **Injuries persist, and that is the hard part.** A man carried off is gone for
  **2–16 slots**; a death is permanent. This makes game N depend on the games before it
  — the one thing this league's determinism forbids — so nothing is stored: the schedule
  is deterministic, therefore **the injury ledger is also a pure function of the slot**.
  `ledgerAt()` folds the season's games forward in order carrying who is hurt and until
  when, memoised and *advanced* (a normal slot roll costs one extra sim, a cold start
  rebuilds the window). **`computeStandings` walks the identical chain**, so the table
  and the broadcast can never disagree about who was playing. A depleted club **calls up**
  from the reserve — the slack between the player pool and `clubs × 6`, which is why the
  pool should run comfortably past the minimum — and a club can never ice fewer than six;
  with the reserve exhausted the injured man plays hurt. Tuned to hold the league at
  **~13% unavailable** (peak 21 of 96, reserve never dry): at the first pass, 40% of the
  league was hurt at once, which makes "their best man is out" meaningless. Under sim v1 a
  death was for the rest of the season.
- **Fights by the fighters (sim v3, `@sim 3` in hockey.bsm).** `simFightV3` plays a fight from its
  own seed and the two men's ratings (`fighterOf`, hashed from the name: power, chin, reach,
  cardio, grip), with the game's momentum (recent goals and hits, the score) as the starting edge.
  Who's on top shifts with each landed punch; a man losing it holds on (`tug`). 12 to 22 things
  happen; it ends in a knockdown, a jersey over the head, or the linesmen, and a linesmen's ending
  with nobody on top is a draw: both sit five, no power play. A face takes a wound (`FIGHT_WOUNDS`),
  and a knockdown on a bad one sends the loser to the room (an `injury` beat, `fromFight`) instead
  of the box. v3 spends the same two calls on the game's rand as v1's fight, so the stream after
  it lines up. The gloves come off once, on `pbp.fight.drop`; no later line says so.
- **Harder fights (sim v4, `@sim 4` in hockey.bsm).** `simFightV3` with `hard` (`FIGHT_V4`): a
  landed punch does 1.45 times the damage and a man goes down at 0.78 of the beating, so about 87%
  of fights end in a knockdown (v3: about 56%) in about 8 punches instead of 11. About one fight in
  six sends the loser to the room, and about one in 35 for eight slots or more, which Rinkside
  X-rays (below). v4's other fight injuries stop at seven slots.
- **Cross-checks and slashes (sim v5, `@sim 5` in hockey.bsm).** A boards hit can now be a
  `crosscheck` (`HIT_STYLES_V5`): in open ice, both hands on the shaft, and the referee calls
  `CROSSCHECK_CALLED` of them (`called` on the beat, then a two-minute `cross-checking` penalty on
  the hitter). Each chance-gap can also bring a `slash` beat (`SLASH_CHANCE`, scaled by the two
  clubs' violence): a man without the puck chops at the hands, wrists, legs or stick of the man
  with it. `SLASH_CALLED` of them are `caught` and go to the box for slashing; the rest play on,
  the booth says nobody called it (`pbp.slash.missed`) and brings it up at the next draw
  (`pbp.slash.recall`), run back if the picture missed it. On the ice a cross-check lands on the
  man's own line through the middle (`open` in `stageHit`), the hitter's hands on the shaft into
  his chest (the `crosscheck` act), and knocks him over backwards. A slash is `stageSlash`: the
  slasher comes up beside him and chops (the `slash` act) as the line airs, and a man nobody
  called it for complains to the referee (`rue`) on the `missed` cue. Both are rolled from the beat's own
  facts, never the game's rand, so a v5 night spends the same rand as v4's until a penalty
  comes of one: v1 to v4 replay unchanged. About one cross-check and three slashes a game, a
  third of the slashes called.
- **The line brawl (sim v3).** Once a game at most, only between rivals, and only in a final
  (`important`, from `override.worldSeries`) or a one-goal third: `BRAWL_CHANCE` a chance-gap,
  about 2% of rival games and 8% of rival finals. Every skater pairs off (each a `simFightV3`,
  cut to eight punches), and in about one brawl in three (`GOALIE_FIGHT_SHARE`) the goalies come out too and fight
  with their whole exchange, under the fight camera (`stageBrawl`). Everybody who fought sits five, so nobody gets a power play.
- **The dead are reprinted (sim v2, `@sim 2` in hockey.bsm).** A man who dies goes to the vat
  for 24–40 slots (`reprintSlots`, three to five game-days), longer than any injury, then plays
  again. The length is hashed from his name and the beat, not drawn from the game's rand, so a
  v2 game is the v1 game beat for beat and only the death's duration differs; regress checks
  it. The chain, the standings fold and regress all book a casualty through `healSlot`. Games
  that aired under v1 replay under v1, so a v1 death stays permanent for its season (the
  [sim switch](#sim-v2) records the slot v2 starts from, in `sports_sim_v2:hockey`). The chain also carries the
  **vat**: a reprinted man is back from it until the first game he dresses for
  (`vatReturnsAt`). That night the booth says so before the drop (`vat.back`, `vat.back.again`
  for a second death in a season, `vat.back.career` once he has died in an earlier season),
  and after a death it says how many days the vat will take (`death.vat`). These lines draw
  from a stream of their own, so no other line moves.
- **The toll is remembered.** The season fold's `toll` is every man's `{ hurt, died }` for the
  season. When a season closes, crowned or not, sportsleague writes it to `sports_season.toll`,
  once, and a man's career is the closed seasons added up (`career` on the extras, one read
  per league, cached until the next close). The booth reads both for `{times}` and
  `{careerTimes}`. Deadball's fold keeps no toll, so it has no career.
- **Live from the venue.** Both sports open on "Live from" their park, the first line after
  the title card ([Live from the venue](#live-from-the-venue-and-the-finals-package-as-built)
  below): the 3-D view flies in over the city onto it.
- **The pregame open.** Both sports put a `pregame` card (`pregameFx` in `index.js`) on the
  line after the venue's: tonight's two clubs with their records and places,
  and the league table with them picked out (the top eight, plus either club if it sits
  lower). It holds 18 seconds, through the matchup line, and the booth's lines run along its
  bottom as a caption strip (`_applyPregame` in `tv.js`). A plain night's matchup line has
  no card of its own; the Cup, the final and a rivalry keep theirs. A final has no table: its
  package goes up instead. The `textgames` rung
  draws the same open in characters, and the `log` rung gets it written out (`pregameLines`).
- **Intermissions.** Between periods the broadcast reads the period back: scoring
  summary, shot clock, penalties, casualties. Every number is counted from beats already
  aired, so an intermission can't disagree with the game. **No intermission in overtime.**
- **Every play is called, in short lines.** Every shot, draw, hit, fight and casualty
  reaches the air, as lines that follow the play the way the rink shows it: the rush touch
  by touch (`rushNames` on the beat says who each carrier index is), the release, the
  save, the draw and who won it, each punch, the hit as it lands. The `pbp.*` pools hold
  them, and 80% are eight words or fewer, so a screen reader finishes one before the next
  arrives. The longer pools ride along as colour. A game generates about 1,150 lines and airs about 1,000 in an hour slot.
- **What the rink shows after the play is called too.** The drop of every draw, where a
  saved puck went (held, kicked to the corner, loose in the slot, rattled off the post),
  the lamp, the scorer wheeling away, the pile-on and the goalie's slump, the glass a hit
  bends or breaks, a helmet off, a stick loose, a man who stays down, the fighters
  tying up and going to the box, teammates round an injured man, the stretcher, the
  goalie heading for the bench, the Zamboni coming on. Where the rink would otherwise
  roll its own dice the narrator decides and the payload carries it (`shatter`,
  `helmetOff` on a hit, `helmets` in a fight), so the line that says the glass went is the
  hit the rink breaks it on.
- **A line holds as long as it takes to hear.** Other sports give every line the same
  hold. Hockey sets `paceCalls` on its module, and the assembler hands it the game's lines
  instead ([hockey-pacing.js](../plugins/broadcast/sports/hockey-pacing.js)): 95 ms a
  character over a short floor, the read-aloud voice's own pace, and 60 ms more for each
  held letter of a drawn-out word ("SCOOOOORES" is held a sixth of a second a letter), then
  scaled to fill 85% of the slot, no tighter than 0.8 (about 76 ms a character). A slot that can't fit the
  game cuts lines the narrator marked optional: colour first (`opt: 'colour'`), then
  optional calls of the play (`opt: true`), longest first within each, and as a last
  resort compresses the holds. The line carrying a payload is never cut. An hour on the
  default clock cuts none in most games and a handful of colour lines in the busiest.
- **The picture moves when the words do.** The narrator tags a line with the moment of
  play it describes (`cue`: a touch, the release, the drop and the won draw, the impact,
  the clinch, a punch, the walk to the box, the medics, a goal's replay and the return to
  live, a big hit brought up at the next stoppage). The pacer turns those into `cues` on the payload, in ms from the start of the
  payload's line, and the director does each thing as its line airs. A line can carry two
  (a breakaway's spring is the pass and "he's in alone" at once). A rush plays only
  the touches the booth calls, and one running behind its lines catches up rather than
  letting the words get ahead.

### The CPhL's clubs (as built)

Eight clubs, every one a neighbourhood side. None is named for or tied to an order or a
corp ([systems-ideologies.md](systems-ideologies.md), [systems-corps.md](systems-corps.md)),
which is why the Longwatch Goons became the District 9 Goons and the Government Whips and
Civic Center Wardens went.

| Club | Home | Colours | Crest |
|---|---|---|---|
| Westside Warlords | the Glasshouse | black and gold | a W of two bazookas and two rifles inside a gem-set bezel; the same stones run along the sweater stripe |
| Boomtown Bulldogs | the Rust Quarter | orange and black | a bulldog's head cut in hard planes, square on and lowered: brow pulled down into a V over narrow yellow eyes, a snarl with the underbite's fangs jutting up past the lip, rose ears pinned back, a stitched scar down one cheek and a studded collar, on a rusted cog |
| Marquee Marauders | the Marquee | navy and white | a great helm with a plume on a heater shield |
| Coldwater Highlanders | the Marrow | the Malcolm tartan | a roaring ginger highlander, full length and braced, woad on half his face, stick raised two-handed overhead like a claymore with the blade turned up; Malcolm kilt and sash with a silver brooch, the plaid flying behind him, hose and brogues with a sgian-dubh; on a parchment field inside a tartan ring |
| District 9 Goons | District 9 | bruise purple and bone | a dented police shield with two side-handle nightsticks crossed behind it; on its enamel a raised fist, knuckles bloodied, thumb locked across the fingers, wrist taped with D9 in marker where the badge number goes. The small crest is the shield and the fist |
| Waterfront Wharf Rats | the Docks | black and silver, with a red pinstripe | a rat in silhouette crouched on an anchor's stock in the harbour fog, back bristling, one eye lit red, incisors bared, claws over the iron and its tail wound round the shank; silver rim light, all of it inside a mooring-line ring |
| St Garneau Guillotines | Nine Elms | red, white and blue | a solid G whose spur and serif are a guillotine in silhouette: the bowl turns up into the posts, the beam is the serif and runs in as the crossbar, the blade hangs between |
| Yard Birds | the Yards | red, white and black | a red pyle fighting cock squared up with his wings thrown wide and his hackles up, glaring down his beak through a scarred brow, sawblade comb with a point broken off, spurs out; on a field of chicken wire torn open behind him |

Each club's keeper wears its own painted mask, the same home and away, his number on the
backplate:

| Club | Mask |
|---|---|
| Westside Warlords | gold; a black faceplate round the cage and over the jaw edged with gold rivets, seven set stones across the brow, a black crown with a stone in every point, the W on the chin |
| Boomtown Bulldogs | orange; black jowls round the cage with the underbite's fangs pointing up at the bars, a furrowed brow, rose ears, a spiked collar round the bottom edge, the crest on the forehead |
| Marquee Marauders | navy; a silver marquee frame round the cage lit with bulbs, searchlights swept back over both sides, stars, the crest over the brow |
| Coldwater Highlanders | green at the front and the Malcolm sett over the sides and back, woad over his left half, ginger brows in a scowl and a ginger beard round the chin, the crest on his right temple, a saltire on the plate |
| District 9 Goons | purple; the police chequer round the head at the brow, a star badge with a 9 on the forehead, a black riot frame round the cage, D9 on the chin |
| Waterfront Wharf Rats | black; round ears (the left one torn), red slit eyes, a grey snout down to a black nose over the cage, whiskers, yellow incisors under it, a stitched scar on his right temple, a silver anchor on the plate |
| St Garneau Guillotines | red; the posts in navy up either side of the cage to the beam across the brow, the blade hanging from it slanted over his eyes with blood off its edge, the crest on the chin |
| Yard Birds | black; the red comb over the crown, white hackles swept back over both cheeks, a horn beak driven down at the cage, yellow eyes under a red glare, red wattles off the chin |

The league's own barn is Golden Goose Gardens, on the old South Gate ground
([proposals/slush-fund.md](proposals/slush-fund.md)). The general `chatter` pool describes it,
the final is played there, its scoreboard is a television on channel 7, and its east stand
carries a shield for every club in the league.

The District 9 Goons are cops, serving and retired, most of them out of Precinct 9.
SPECTER-PD is the city's police, not an order or a corp, so the rule above holds.

The St Garneau Guillotines are Father Jerome's pet project, the parish club of St Garneau's
on Kessler Street. Father Jerome is Long Watch in content (`npc_father_jerome`), but that's
his business: the club is the parish's, and nothing on air ties it to the order.

The Highlanders' tartan is the Malcolm sett as W. & A. Smith recorded it in 1850
(`K/4 Y4 K4 G24 K24 DB24 R4 DB4 R4 DB24 K24 G24 K4 LB/4`, 344 threads), transcribed from
the Tartan Dictionary and not yet checked against the Scottish Register of Tartans. Its green
and blue are a shade brighter than the cloth: at a badge's size the true dyes sat so close to
the black that the check read as one dark mass. The crest weaves it at 0.24 units a thread,
about two repeats across the badge.

**Where it lives.** The look of a club is content: `sports_pools.clubs` on the Cluster Puck
broadcast row, keyed by club name, holding `district`, `home`, `colours`, `crest`, `mask`,
`kit.home`, `kit.road`, and `sett` or `gems` where a club has them. Its authoring source
is [scripts/content/build-cphl-clubs.mjs](../scripts/content/build-cphl-clubs.mjs), which
builds the crests from rules (the bezel's 24 stones, the chain's links, a weapon laid
along a stroke) and writes `clubs` into the row and nothing else. Run it after editing a
club; `--check` fails if the row is behind the script. `build-cluster-puck.mjs` carries
`clubs` across when it rebuilds the row from the `.bsm`. The same run writes
`client/shared/cphl-crests.js`, each club's colours, sett and small crest, which GLASS paints
on the shields of Golden Goose Gardens; the renderer has no server to ask, and `--check` fails
while that copy is behind too.

A mask is `{ w, h, base, trim, edge, layers, number, settUnit }`: layers in a 512 x 256
box that is the mask flattened (`maskUV` in `arena-mesh.js`). x runs once round his head
from behind his right ear, through the face at 256 and his left side at 384, to behind his
left ear at 512; y runs from the crown to under the chin. `base` fills the shell under the
layers, `number` says where his number is lettered and in what colours, and `trim` and
`edge` are the colours a renderer without the art uses (the 2-D keeper, through
`maskColours` in `hud.js`). A shape drawn flat in that box is squeezed sideways toward the
crown, so the script draws in `surf`, a frame on the mask's own surface measured in
radians of arc. The opening over his face is cut out of the shell (`maskOutline`), so art
can run under it. Repeated pieces (rivets, bulbs, stones) are joined into one layer per
part, which keeps the eight masks to about 82 KB.

The client side is engine: [club-crest.js](../client/game/js/panels/club-crest.js) knows
no club. It keeps the set the server sent, draws a crest from layered paths as inline SVG
(`crestSvg`) or onto a canvas (`paintCrest`, Path2D), and weaves a sett from its ticket.
A crest is `{ box: 100, layers, small }`: `small` is a simpler drawing used under 34px,
because the full one turns to mush in a score bug. A layer's fill can be `'sett'`, or a linear or
radial gradient in the box's units (`{ lin: [x1, y1, x2, y2], stops }` or `{ rad: [cx, cy, r], stops }`),
which both `crestSvg` and `paintCrest` draw.

**How it reaches a viewer.** Payloads never carry the set. Every hockey score bug and
gameday payload carries `clubsRev`, a short stamp of it (`clubsRevOf`). A client without
that revision sends `tv_clubs` once; the plugin answers with `{ type: 'tv_clubs', sport,
rev, clubs }` (about 190 KB, masks included), and the client keeps it in memory and in
`localStorage` for the next visit.

**Where the look shows.** Score bug and both standings tables (crest beside the name),
the matchup, rivalry, Cup, goal and fight cards, Rinkside's header, jumbotron cards,
intermission board and fight HUD. `kitFor` in `director.js` dresses a side in its club's
authored kit (home at home, road away). GLASS 2's jersey atlas paints the kit's hem bands,
yoke, crest (the small drawing), number colours, the Warlords' gem row and the
Highlanders' tartan body; `arena-mesh.js` takes the kit's sleeve and sock bands; GLASS 2
paints each keeper's mask from the club's `mask`; the 2-D `figure.js` takes the bands,
number colours, crest decal and the mask's colours. Centre ice still carries the CPhL mark.

### League players who are NPCs (as built)

Each CPhL club's captain, goalie and rising star is an NPC (`content/npcs/npc_cphl_*.json`),
24 men. The NPC names the roster man he is in `flags.cphl` (`{ player, club, role }`), and
everything else comes from the league, so nothing about a game is stored on him.

- **He goes to his club's games.** His `studio_zone_id` is rinkside at the Gardens, so he has
  the studio actor's graph. The broadcast plugin's NPC schedule checker answers for a bound
  man first (`leagueNpcWhere`): he's on shift while his club plays and from 60 in-game minutes
  before its slot (`LEAGUE_CALL_MIN`), the Cup final included. Off shift he walks out of the
  barn and lives his day like any actor.
- **The injury list keeps him away.** A man the chain has unavailable misses the game and
  stays off shift.
- **The vat takes him out of the world.** At the slot's turn after the game he died in,
  `applyLeagueNpcState` takes him off his zone ("Two medics carry him out under a sheet") and
  puts him in the engine's dead state (`_dead`, `_inVat`, no `_respawnAt`), so he can't be
  seen or talked to and his AI is skipped. When the vat lets him go it sets `_respawnAt` to
  now and the engine's own respawn (`npcWanderTick` in gameLoop.js) puts him back at home.
- **He talks about his season.** `npc.cphl.season` is his line from the season fold, in the
  first person (`seasonLine` in [sports/league-npcs.js](../plugins/broadcast/sports/league-npcs.js)):
  games, goals and assists, or a goalie's wins and saves, then what it's cost him this season
  and in his career, and whether he's on the injury list or due back from the vat. His
  dialogue's `season` node says it as `${npc.cphl.season}`.
- **One tick, all RAM.** `leagueNpcTick` runs once a minute while anyone's online, reads the
  slot's clubs, the injury list and the vat from the chain (`ledgerAt`, `inVatAt`,
  `vatReturnsAt`) and applies them. No query.
- **Homes.** A club's captain and star share a flat in or near the club's district; the
  goalies pair off across clubs in Corbett Mansions. Every flat has an `npc_residences` row.
  Three goalies are family of NPCs elsewhere (`flags.kin`): Okafor's mother runs the
  Coliseum box office, Kasprzak's sister is Minnow, and Marsh's relative is Windy at The Reach.
- **Regress holds the files to the roster.** Every bound man has to be on the roster of the
  club his file names (`rosterFor`), the goalie in the goalie's place, one man per club per
  role, housed in a flat with a residence row, and with the season line in his dialogue. A
  change to the club list or the player pool that redeals the rosters fails it by name.
- **A death in the street sends him to the vat too.** On `npc.killed`, `onLeagueNpcKilled`
  takes away the engine's 60-second respawn synchronously, before anything awaits, and
  records `{ name, from, heal }` in the world flag `sports_street_deaths:hockey`: `from` is
  the slot after the one he died in and `heal` is `from + reprintSlots`. The vat has him from
  the moment he dies (`streetVatAt`). The league loses him from `from`, so the game airing as
  he dies and every game before it replay as they aired. Like the sim switch, the slot comes
  from the server's clock, so the server records it once. The chain books it at the end of
  the step before `from` (or as a chain starts at `from`), the standings fold books it at
  `from` and counts it in his toll (`foldStreetDeath`), and a chain or graph already built
  past `from` is dropped. Records are loaded at startup with the sim switches and kept until
  4,000 slots after they heal. A death by another NPC's hand counts the same.

### The First Generation (as built)

Deadball's first augmented and mutant players: 32 of them, eight from each of the Ascendants, the Long Watch, the Wildblood and the Null, in `client/shared/deadball-gen1.js`. `@firstgen on` in `baseball.bsm` (`sports_pools.sim.firstGen`) turns them on. Off, nothing reads the file.

- **The draft.** Each club takes two a season, off the season's number (`gen1Draft`), so sixteen play and sixteen sit out. The Westside White Sox and the Docks District Dolphins take Ascendants only. The Crows take two Long Watch and pick first. Every other club takes two from the Long Watch, the Wildblood and the Null, from two different orders. No club gets two men for the same place in the field.
- **The rosters.** `clubRosters(teams, players, season, { firstGen })` plays the draft into the plain rosters (`gen1Rosters`). A fielder takes the place he plays, a pitcher a turn in the rotation, and whoever he displaces sits the season out. The plain rosters are still walked forward without them, so turning it on or off moves nobody else.
- **The play.** A Gen 1 man's legs, arm and quickness come off his ratings instead of his name's hash (`gen1Trait`), and his hand off his row (`gen1Hand`). A Wildblood leaper steals, and an Ascendant arm throws runners out.
- **The TV.** A payload names the batter and the pitcher. A game with Gen 1 fielders also carries `gen1`, the fielding side's men by place, and `diamond/cast.js` puts them there. `gl/ballplayer-mesh.js` `gen1Gear` fits each man's gear over his club's kit in his order's colours: Ascendant white plate and clinical blue light, Long Watch cloth and feather in earth tones, Wildblood red hide, horn and bone, Null gunmetal to black with white light. Every one also wears his order's band on the left arm, a lit ring at each ankle, war paint, and eyes in his order's light. `gl/ballpark.js` `gen1Fx` adds lights round each one on the field, off the world's clock: turning motes and a scan line for an Ascendant, drifting motes and ground ripples for the Long Watch, embers and a speed streak for the Wildblood, blinking shards for the Null.
- **The lab.** `tools/modelshop/first-gen-lab.html` draws all 32 in ROOM's close-up figure, in the club kit the draft gives them.

### Deadball's clubs (as built)

Eight clubs since October 2026, down from sixteen, as the CPhL has. The list is `::teams` in
`data/scripts/baseball.bsm`; the row's `sports_pools.teams` mirrors it, and regress fails while
they differ or while the count isn't eight.

| Club | Home | Colours | Crest |
|---|---|---|---|
| Basin Blue Birds | Old Coldwater, by the Meridian | the Blue Jays' City Connect set: night blue, royal and red | a night-blue roundel ringed in royal and red, two ash bats crossed behind, and on it a blue jay's head in profile: the crest raised in three swept feathers, a short black beak open on a red mouth, the black bridle cut down over a red-ringed eye, the pale cheek inside the black necklace; a red BLUE BIRDS banner across its foot and three stars under it |
| Coldwater Crows | Coldwater | red, black and bone | a die-cut red sticker after a 1909 minor-league one: "Still Watching" round the arch, a crow cawing with its wing half raised, the primaries swept back, and its talons hooked over a bat, the club's name in Tuscan capitals over "Baseball Club", "Est. 2022" down the left and "Deadball" down the right |
| Boomtown Bombers | Boomtown, in the Rust Quarter | navy and white, pinstripes at home and a lone script B on the chest; BOOMTOWN across the road greys | a pinstriped navy roundel ringed in white, and an aerial bomb in gunmetal diving through it: a shark's mouth and an angry eye painted on the nose, the script B on its flank, yellow bands, boxed fins, speed lines |
| Westside White Sox | the Westside, by the Glasshouse | black, silver and white, black pinstripes at home; SOX at home, WESTSIDE away | a black roundel ringed in silver, WESTSIDE round its foot, and a gloved fist in a studded cuff swinging a white sock with a padlock bursting out of its torn toe, blood flying off it |
| Rustpile Red Sox | Rustpile, in the Rust Quarter | red, navy and white: home whites with red letters edged in navy, red stirrups; RED SOX at home, RUSTPILE away | a rusted cog round a navy disc, RUSTPILE round its foot, a red sock with a navy heel and toe hung on a chained meat hook through its cuff, dripping |
| Marquee Mastodons | the Marquee | maroon, grey and white; MASTODONS at home, MARQUEE away | a dark disc in a maroon ring set with lamps, as the Marquee's fronts are, and a mastodon charging head-on: shaggy dome, ears flared, eyes burning under a heavy brow, mouth open, trunk curled, two ivory tusks sweeping out past the ring |
| Docks District Dolphins | the Docks | aqua, orange and navy: aqua edged in orange on white at home, white on aqua away; DOLPHINS and DOCKS | a navy roundel ringed in aqua, a blood-orange sun going down behind black water, and a scarred dolphin bursting out of it, jaws open on its teeth, a mean eye and a nick out of its fin |
| Yards Yellowjackets | the Yards | yellow and black: black on yellow at home, yellow on black away; JACKETS and YARDS | a black honeycomb cell ringed in yellow, and a yellowjacket head-on: black compound eyes in a scowl, mandibles open, wings spread and veined, six hooked legs, the banded abdomen down to a stinger with a drop of venom |

The six took the Rats', the Wolves', the Slaggers', the Moles', the Drowners' and the Saints'
places on 2026-10-24, matched by district, each keeping its slot in the schedule (the Red Sox
the Rats', the Mastodons the Wolves', the Yellowjackets the Slaggers', the White Sox the
Moles', the Dolphins the Drowners' and the Bombers the Saints'). The sim never reads a club's
name, so every game plays as it did; a stored row (a bet, a past final) keeps the name it was
written with. The kits are after real clubs' cuts and colours (the pinstripes, the stirrups); the
crests and wordmarks are original.

The Blue Birds are the oldest club in the league, from before the collapse, and Sir Charles's
club: the booth says he never missed a home game and never had a kind word for the Crows.
Their founding year (2019 in the data) is a placeholder nobody has settled.

The Crows are pre-collapse too, founded in 2022, and the Blue Birds' rival ever since. They're
the Long Watch's club. Nothing on air says so, because the Watch keeps to the dark; the booth
only notices what anyone could: no augmented man has ever worn the uniform, nobody signs
for them as a free agent, and crows sit on the light towers on game nights. The CPhL's rule
that no club is tied to an order doesn't bind Deadball, and this exception is deliberate.

**Where it lives.** `sports_pools.clubs` on the Deadball row (`bc_1783289744953`), the same
seam as the CPhL's: `district`, `home`, `founded`, `colours`, `crest` and `kit.home` /
`kit.road`. A kit uses the names `KITS` in `gl/ballplayer-mesh.js` reads (`base`, `ink`, `trim`,
`cap`, `under`, `helmet`, `belt`) plus `bill`, `pants`, `stirrups`, `fabric`, `number` and
`wordmark`. The authoring source is
[scripts/content/build-deadball-clubs.mjs](../scripts/content/build-deadball-clubs.mjs); it
writes `clubs` and nothing else, and its `--check` gate fails while the row is behind.
`build-deadball.mjs` carries `clubs` across a rebuild. The crest's lettering is the legend
face's strokes (`LEGEND_STROKES` in `client/shared/legend-font.js`) drawn as stroked paths with
slab serifs and Tuscan spurs added, which keeps the Crows and the Mastodons to about 20 KB; the rest are
10 to 16 KB. Regress holds every Deadball club under 24 KB.

**How it reaches a viewer.** Every Gameday payload carries `clubsRev` (`clubsRevOf`, now in
`sports/clubs.js` and shared by both sports), and the client asks with `tv_clubs` as it does
for hockey. The crest shows on the score bug, both standings tables and the matchup cards;
`_crest` in `tv.js` looks a name up in either league's set.

**What the players wear.** In the Grandstand a side whose club has an identity wears its own
kit: the home kit at home and the road kit away, its `wordmark` arched across the chest, its
`number` colours on the back, and the crest's `small` drawing on the cap and the helmet.
`sideKit(side, team)` in `gl/ballplayer-mesh.js` picks it, filling anything the kit leaves
out from the house kit; a club without an identity wears the house kit (home cream with navy
pinstripes and teal, away grey with black and rust). `diamond/kits.js` paints the atlas from
it, keyed on the kit's `sig`, and `gl/ballpark.js` keys each body on it too, so when the set
arrives mid-game the Grandstand repaints and rebuilds the side wearing it. The graphics'
two colours follow the worn kit: the kit's ink on top when the ink is a colour (its trim when
the ink is black or grey), the darkest of ink, base and cap under it. Only `fabric:
'flannel'` gets the speckled cloth. The pair comes from `sideColours` in `gameday.js`, which
the 2-D Gameday shares: its fielders' discs take the fielding side's two colours and the batter
an edge in the batting side's top one, from the next payload after the set arrives.
`tools/sandbox/deadball-park-test.html` loads the set from the row; `?clubs=0` leaves it out.

### Leagues (`sportsleague`)

One season **per sport**. `sports_season` carries a `sport` column with a
`(sport, season_no)` key, so both leagues number their own seasons from 1. Standings stay
a **zero-write computed fold** over the deterministic schedule, but *what* a game folds
into belongs to the sport module (`SEASON` in `sports/<name>.js`):

| | Deadball | Cluster Puck |
| --- | --- | --- |
| Table | W · L · PCT · RDIF | W · L · **OTL** · **PTS** · GD |
| Points | — | 2 for a win, **1 for losing past sixty** |
| Extras | — | scoring race + season casualty/death count |
| Final | **Curtain Call** (`curtaincall`) | **Coldwater Cup** (`cup`) |

A postseason takeover applies **only to its own sport** (`overrideFor(script)`) —
handing the Curtain Call's finalists to the hockey sim would put two ballclubs on the ice.

**A new roster starts a fresh season.** Each league in `LEAGUES` can name an `era`, and a
season records the era it opened in (`sports_season.era`). When they differ, the next
season tick closes the open season with no champion and opens a fresh one, whatever phase
it was in, so the new clubs start at 0-0 on the deploy that ships them and a Cup final
seeded with clubs that no longer exist never airs. The CPhL is on `cphl-8`, the eight
neighbourhood clubs above; every hockey season opened before that has no era and closes on
the first tick after the deploy. Change the era only when the roster changes. Deadball is on
`deadball-rosters`, the eight clubs above playing their season squads (below); its
sixteen-club seasons had no era and close the same way.

**The clubs' history on air** ([sports/club-lore.js](../plugins/broadcast/sports/club-lore.js)).
Each club has a story worked out from the league's closed seasons (`sportsleague.getHistory`):
Cups or Curtain Calls won, back-to-back runs, finals lost in a row, droughts, never having won,
and where it finished in each of the last five months against where it stands tonight. A season
counts for a club only if the club is in it or it was played under today's roster era. Nothing
is stored but each season's final table, so the story moves the month a result changes it: the
champions are a dynasty until someone beats them, and a club that finished last twice and sits
second tonight has turned it round. Two clubs that have met in a final have a rivalry (`lore.rematch`,
`lore.rivalry`, `lore.rivalry.owned`). Cluster Puck says the rivalry and the bigger story before
the drop and one more in each intermission; Deadball's booth tells them at the changeovers, Dusty
first, before the first pitch and now and then from the 3rd to the 8th, four a game at most. The
lines are the `lore.*` pools in each script, drawn on a stream of their own so no other line
moves, and a script without them says nothing about the past.

**Staff can start either league over** from the dev panel's 🏆 Leagues tab, which sportsleague
brings itself. The open season closes uncrowned and a fresh one opens 0-0 from the next game,
still ending on Cup day; a box on the tab also wipes that league's history back to Season 1.
Details in [the plugin README](../plugins/sportsleague/README.md#seasons--the-curtain-call).

**Deadball's season squads (sim v3).** From `@sim 3` a club keeps thirteen men a season: nine
who play where they always play, three starters who take turns by the day, and a bench man who
spells a regular every fourth day. Between seasons (the in-game month) each club changes about
two men: one release most seasons, replaced off the unsigned list, and five like-for-like trades
across the league. The squads are a pure function of the season (`clubRosters` in
`sports/baseball.js`), walked forward from the first deal at `ROSTER_ANCHOR`, so nothing is
stored and every server deals the same men. The pool must hold at least clubs × 13 names; the
slack is the unsigned list. Before v3 the pool was shuffled and dealt fresh every game, and the
games that aired under v2 still replay that way.

### The rink sub-screen (Rinkside, as built)

**The X-ray replay.** A hit, a fight or a death that puts a man out for `XRAY_SLOTS` (8) or more, or
kills him, is run back once he's down (`D.xrayPending` in rink/director.js), seen or not. The
replay slows to 0.16 round the impact and holds the slow-motion and the X-ray until he's on the
ice (`landAt` in rink/replay.js), and GLASS 2 sees through him: the picture darkened and blued,
his flesh a faint shell, his skeleton lit, and the bone the hit picked (`xrayBone`, `fightBone`)
breaking, with chips thrown off it ([gl/arena-xray.js](../client/game/js/panels/gl/arena-xray.js)).
The viewer's gore button (`rinkXrayGore` in this browser) sets how much: `full` adds his organs
and the blood, `bones` is the skeleton alone, `off` replays it as an ordinary hit. The 2-D
renderer shows the slowed replay without the X-ray. A fight in the vertical view swings the camera
round to the broadcast side (camera.js `want`) and back after, and the men standing round go
round the end of it rather than skate across the lens.

[client/game/js/panels/gameday-rink.js](../client/game/js/panels/gameday-rink.js) is the
CPhL sub-screen. It keeps the Deadball view's interface (`apply`, `clear`, `setCaption`,
`showIdle`, `showCard`), so tv.js picks a view by sport and nothing else changes. The file
is the shell: the header, the strip, the caption, the jumbotron cards, the intermission
board, the sound mapping and the frame loop. The work is in `client/game/js/panels/rink/`:

**The clock and the power play.** A play's payload carries the clock at its moment
(`clockSecs`), and the header runs down to it and stops there till the next play, as a clock
stops at a whistle. It runs at one pace for the night, `clockRate` (game seconds a real
second), which `paceClock` in [hockey-pacing.js](../plugins/broadcast/sports/hockey-pacing.js)
sets from how long each payload is on air (`spanMs`, filled in by `assembleSportsGraph`): the
rate 85% of the gaps between plays fit inside. A gap that won't fit runs just fast enough to
arrive by the time the clock next has to move (`runMs`). Before this the header ran down at
a second a second, faster the further behind it was, which raced and crawled.
From sim v8 every beat carries `box`, each man serving and his game seconds left, and the
narrator turns it into `pp` (`ppOf`): the club with the extra man, the men a side and the
seconds until that changes. The header names both sides: the club with the extra man as its
crest and abbreviation with POWER PLAY (and `5-ON-3` when it's two men), the time counted
down with the clock, and the other club SHORTHANDED; `4-ON-4` when both boxes are level. The
TV's score bug puts `PP` and `SH` on the two clubs' own rows, the men a side and the time in
its state chip. A beat's `strength` is the attacking side's, so it flips PP to SH as the puck
changes hands; with `pp` to read, both show `strength` only for an empty net.

**Who is in the box.** `pp.box` names each man serving and his seconds left. The rink draws it
as a PENALTY BOX panel on the picture (each man's crest, name, what he went for and his time,
counted down with the clock), and the score bug as a BOX line under the scores. The calls get
lower thirds on the rink: the penalty (the man, the infraction, his minutes and whose power
play it is), a delayed call, a penalty a goal wiped out, and an injury (the man, the wound,
out for the game, and how many skaters his side has left). On a TV without the 3-D view open
the same calls are full-screen cards (`hockeypenalty` and `hockeyinjury` sportsfx). Their
screen time is `show`, not `duration`, because the pacer holds a line for its card's
`duration` and these must not move the game's timing. None of it shows in a seat.

On the ice a man sits in the box until a play's game time (`period` and `clockSecs` on the
payload) passes his minutes, then gets up and walks behind the boards to his own bench and is
off (`outOfBox` in rink/director.js). He never steps onto the ice: his side got its man back
when the play's strength said so, over the boards by the puck (`lineUp`), and a man skating
out mid-rush moves the play off the booth's call. Until he's off he stays `boxed`, so his
side's play doesn't count him (`W.mates`). Before this the director read the payload's
`clock`, which is text ("07:12"), so a man sat in the box to the end of the period.

**The delayed penalty (sim v9).** A foul by the side without the puck isn't whistled at once.
The sim pushes a `delayed` beat (the man, the infraction, `benefit`: the club playing on), the
side with the puck plays its chance six on five (`DELAYED_GOAL_MULT` on the goal weight), and
the whistle goes when the offending side touches the puck: its goalie's save (any save counts
as frozen), a block, or a clear (a wide or a post). That `penalty` beat carries `delayed` and
`touch`, and the draw is in the offending end. A goal on the call wipes out a minor (a
`penalty` beat with `waived`, nobody boxed); a major is still served. A foul by the side with
the puck is whistled at once, as before. While the arm is up no fight, big hit, scrum, brawl
or overtime death is rolled, because nothing else can stop play. The rink holds the referee's
arm up, takes the benefiting goalie off for the extra attacker and brings him back at the
stoppage (`stageDelayed`, `endDelayed`); the header shows DELAYED PENALTY and the bug
`DELAYED · ABBR`. `scripts/shapes/rink-delayed.mjs` checks the sim, the booth and the view.

**The empty net (sim v12, `@sim 12` in hockey.bsm).** A side one or two behind in the last 90
seconds pulls its goalie (`pull`). Before v12 a shot at that net rolled the ordinary table, so the
man on the bench made saves, froze pucks and left rebounds, and Rinkside could only show them as a
post or a miss. From v12 it ends as a goal, a post, a miss or a block (`EMPTY_NET_TABLE`), and a
putback off the post as a goal, a post or a miss. The beat's `goalie` is empty, so a goal into an
empty net counts as a shot for the shooter and isn't on the goalie's record. The goal weight is
`EN_GOAL_MULT` and the shooting side's rating, without v11's cut or the goalie's rating. Over
1,600 games about 36% of the chances go in, which is 0.34 empty-net goals a game (v11: 12% and
0.13) and takes a game from 5.25 goals to 5.47. Both goalies are back when a period starts, as they
are in the rink; before v12 a club that tied it with its goalie off played overtime with no goalie.
A club that ties it before the horn still plays out the period with the net empty (one game in
about 40), because nothing tells the rink to send him back.
`scripts/shapes/rink-emptynet.mjs` checks the sim and the booth.

**The picture comes first.** The view gets whatever box the set gives it: about 378×306 on
a portrait phone, 536×251 on one turned sideways, 754×393 on a desktop. Its text is in rem,
so the text grows with the Font Size setting while the box doesn't. So the text is bounded:
one score line, and a caption of two lines with room kept for two, so the picture doesn't
move as calls alternate. Container queries on `.gdr-wrap` (in rem, so they move with the
text) do the rest:

| The box | What changes |
|---|---|
| under 30rem tall | the strip and the rush go; the caption calls the same play |
| under 32rem wide | a compact score line, smaller jumbotron cards, a tighter intermission board |
| wider than 2:1, or under 15rem tall | the score line and the caption go over the picture, as a broadcast's graphics do |

The jumbotron cards and the pre-game veil go on the picture (`.gdr-rink`), not the whole
view. A goal gets no card there: the lamp, the horn and the wipe into the replay announce
it, and a card sat over the scorer's celebration. The full-screen goal card still shows on
a set with Rinkside shut.
The set sits the view between its header and footer as they really are: tv.js measures them
into `--tv-head-h` and `--tv-foot-h` on the window, since both are in rem and a phone's footer
is shorter.

| File | What it holds |
|---|---|
| `geo.js` | The sheet in feet: 200 by 85, goal lines at 11 and 189, blue lines, dots, boards as segments, 24 far glass panels. `GEO` and `DOTS` in model units for the broadcast regress. |
| `sim.js` | The world, stepped at 120 Hz: skaters, goalies, officials, medics, the ice crew and the nets they move, the puck, debris, severed limbs, particles, the glass, the Zamboni. Between beats it plays cosmetic hockey. |
| `zamboni.js` | The Zamboni's pattern: the path, a driver's speed along it, and `coverage()`, the proof it covers the sheet. Pure. |
| `puck.js` | The puck's physics: one step of its flight through the shapes of the goalies, the men, the nets, the boards and the glass. Pure. See *The shot* below. |
| `shot.js` | The adviser: tries shots in that physics and picks one that ends the way the server said (`W.shotPlan`). |
| `goalie.js` | How a goalie moves, by himself and on a list of timed cues, so the adviser can run him ahead. |
| `director.js` | One payload in, choreography out. `SAVE` and `kitFor` live here. |
| `camera.js` | The broadcast camera both renderers draw through: its modes, the easing, the projection `P`, and `matrices()`, the same camera as GL matrices. |
| `render.js` | The 2-D renderer: Mode-7 ice, the bowl, the boards, the reflections, the overlays. The fallback when there's no WebGL2. |
| `hud.js` | What both renderers share besides the camera: the officials' and medics' kits, `bodyOpts`, the fight pips, the banner and the REPLAY bug. |
| `replay.js` | The instant replay: the last ten seconds of what the renderers draw, and the stand-in world they draw from while it plays. |
| `rig.js` | The 21-joint skeleton: skating strides, shots, passes, dekes, checks, punches, goalie saves, ragdolls, the stick solver. |
| `figure.js` | Bodies drawn as volumes: tapered limbs, a padded torso, kit, cage or visor, gloves, skates, blood. |
| `textures.js` | The ice canvas and everything painted into it, the dasherboard ads and the crowd. |
| `../gl/arena.js` | The GLASS 2 renderer (WebGL2), the one the view prefers. See *Two renderers* below. |
| `../gl/arena-mesh.js` | Bodies, nets, the Zamboni, the puck, debris and limbs as triangles, built each frame from the joints. Pure, so the smoke gate runs it in node. |
| `../gl/arena-heads.js` | The heads: the street figures' generator, drawn from the records `arena-mesh.js` leaves. |
| `../gl/arena-crowd.js` | The bowl of seats round the sheet and the fans in it: where every seat is and the order they sell, the fans as instances, and their shaders. Pure, so the arena smoke checks it in node. |
| `faces.js` | Which face, eyes and haircut a man gets, off his name. |

**Frames.** The sim's payloads speak fractions of the sheet (`x` along it, `y` across it);
`geo.js` converts to feet once. `y = 0` is the camera side. The away club attacks `+x`
every period, which is how `synthPossession` writes its keyframes, and a goal's last
keyframe (`x` ≈ 0.955) lies past `GEO.goalLine[1]`, which the broadcast regress asserts.

**The bodies (GLASS 2).** A skater's legs and arms are each one surface swept down the
joints they run through (`limbRings` in [arena-mesh.js](../client/game/js/panels/gl/arena-mesh.js)),
so a knee or an elbow bends the one shape rather than two tubes meeting in a seam, and the
profile is the kit over its pads: pants wide over the hip pads and thigh to a hem above the
knee, the sock over the shin guard and out over its knee cup, a sleeve over the elbow pad and
loose at the cuff over a gauntlet glove. His sweater is boxy over the shoulder pads and hangs
over the top of the pants. An official, a medic and the ice crew wear trousers to the skate. A
goalie's pads are flat-faced boards about eleven inches wide with the knee stack on top. A near
skater is about 3,300 triangles (the arena smoke holds him to 3,600 and a full frame to 60k).
The 2-D renderer (figure.js) keeps the slimmer shapes.

**The crowd (GLASS 2).** A bowl of sixteen rows of seats runs round the whole sheet behind the
glass, corners and all, a seat back and pan a place, and a fan sits in as many as the night
draws ([arena-crowd.js](../client/game/js/panels/gl/arena-crowd.js)). The fan is Deadball's
([gl/fan-vat.js](../client/game/js/panels/gl/fan-vat.js), his clips baked into a texture) instanced a
seat, at the far level or, big on the screen, the near one, so a full house is two draw calls a
pass. Until the bake is back from its worker there are no fans. The narrator puts `gate`, the share of the seats sold, on every payload: a Cup
final sells out; otherwise it's the two clubs' places in the table, a rivalry on top, and the
night's luck off the seed, between 0.3 and 0.97. Seats sell best first (low, near centre ice,
with chance in it), so a thin house leaves the upper corners and ends empty. Most fans wear the
home colour or their own clothes; the visitors' sit mostly in one far corner in their club's
colour, and each side stands up for its own goals (`roarOf`). The broadcast cameras don't draw
the near stands they sit in, and the vertical camera doesn't draw the end behind it: the seats
and fans are kept in four groups by those two tests, and a hidden group costs nothing. The
quality rungs thin the fans too (`crowd`, down to 0.45), dropping the worst seats first. The
2-D renderer keeps the painted crowd.

**The stat line.** While a goal is run back, a lower third puts up the scorer's season: games,
goals, assists, points and shooting percentage, tonight's included, and a tag on his second goal of
the night or a hat trick, over four bars for his speed, hands, passing and checking (his rink
ratings, the ones he skates and handles with, on a 40 to 99 scale). After a glove, pad or
breakaway save, one puts up the goalie's for five and a half seconds: games, wins, save percentage,
goals against average, and his saves tonight. The numbers are the league's: the standings fold
keeps every skater's and goalie's line (`foldExtras` and `summariseExtras` in hockey.js), the
broadcast hands it to the narrator as `season`, and the narrator adds tonight's from the beats so
far and puts `scorerLine` on a goal's payload and `goalieLine` on a big save's. The sweater
number and the ratings are the body wearing his name. The rink smoke fails a goal's replay without
its scorer's card or a big save without its goalie's.

**The ink.** A thick dark outline round the players, as a cel-shaded game draws them: each body
is drawn again before itself in the ink colour, pushed out along its normals by about a tenth
of a foot on the screen (held between 1.2 and 3.6 px of a 900-wide picture) and set a little
behind it, so the line shows round the edge and round an arm or a stick in front of him. It's on
by default; the person button on the picture turns it off for that browser (`rinkInk`).

**Small motions.** At a whistle, once a man has coasted down, he takes a breather: bent over,
gloves on his knees, the stick across them, and up again as play goes on (`rest` in rig.js,
off the sim's `idle`). A man a give-and-go is going to calls for it with two taps of his blade
on the ice (`tap`) before it's played.

**The hands ease.** A pose that changes its mind (one-handed at speed and back, shielding the
puck, reaching to defend, a pass ending) used to move both hands to the new place in one frame,
stick and all. With a stick in his hands, the stick fit decides them, and its blade is where a puck
he carries rides (`pocketOf` in sim.js), so the blade is never eased: the top hand's direction from
the blade is, at the stick's exact length, and the bottom hand moves with the stick (`easeStick` in
rig.js). Without a stick fit (an official, a fight, a stick held up or across) both hands ease
straight to their places (`easeHands`). About a quarter of a second for an ordinary move, quicker
in an action, and nearly at once in a shot, a deke or a punch. The head turns the same way, slower
(`easeLook`), and a goalie's hands ease quickly. The easing is kept on the body against the
instant, as the blade's is, so the picture and its reflection ease once.

**No glove behind his back.** With the blade on the ice (or lifted no higher than a lift takes it,
`GRIP_HIGH`), the top hand is somewhere on a circle a stick's length round the blade, at whatever
height the glove is. `gripOnIce` in rig.js picks the point on it nearest where the pose wants the
hand that is inside the arm's reach, outside the sweater, on the top hand's side, in front of his
hips, and with the shaft lying as a stick lies rather than stood up: a coarse ring, then refined, so
the grip moves smoothly. Out of reach is never chosen, because a grip past it makes the fit bring
the blade in, and the sim carries the puck in the drawn blade's pocket. Keeping the shaft's heading
instead (the first fit) put both gloves in the small of his back whenever the blade came in close:
10% of the time he carried the puck and 43% of a lift. The pose's own top hand sits in front of his
belt, measured down his lean, so a man bent well over holds it at his hip, and one-handed at speed
the arm is long and out ahead of him. A free hand (a shove, a hold, a hand swinging off the stick)
is kept off his back by `handFront`. `rink-smoke` samples every skater's gloves through both games
and fails if more than 0.3% are behind him; it was 0.9% before.

**One shape for every body.** Every field the sim, the director or the rig hangs on a man is
declared in `makeBody` (sim.js), in one order, undefined until it's used. Added as they came
up, each man collected them in an order of his own and V8 gave each man a hidden class of his
own, so every hot function saw a dozen shapes and the optimiser kept compiling them again;
declared up front, the rink smoke takes about a third less CPU. A new field goes there too.
The ice cuts ask for the skates alone (`skaterFeet`), which skips the arms and the stick.

**Nothing on the ice decides anything.** The sim on the server decided every shot, save,
hit, fight and injury before the broadcast began. Between beats the world plays hockey on
its own (carries, cycles, passes, dekes, dump-ins, rub-outs, a goalie playing it to his
defence), and that hockey never shoots. A net lets a puck in only through its mouth and
only while `W.allowGoal` names it, which the director sets for a goal and nothing else.
A plan to reverse this, with the server playing each featured game as free hockey before it
airs, is in [proposals/cluster-puck-free-play.md](proposals/cluster-puck-free-play.md) (design),
with its AI in [proposals/cluster-puck-ai.md](proposals/cluster-puck-ai.md) and the look that
follows it in [proposals/cluster-puck-glass2.md](proposals/cluster-puck-glass2.md).

**What the director stages.** Each payload type has a stager. Each one takes the men and
the puck it needs, walks them through the beat and hands them back to the ambient play.

- *Chances and goals* play the possession keyframes: carries, passes to the man who carries
  the next touch, battles and dump-ins chased down, dekes past a man standing the carrier
  up. With cues on the payload each called touch happens as its line airs; without them a
  rush starts late when the whole chain would run past about five seconds. A pass is played
  the kind the booth called it (`pass` on the touch's cue), through `passPlay` in
  `rink/sim.js`, which turns a kind into a pose (a `SHOTS` key in `rig.js`) and a speed. A
  drop is set up while its line is still to come (the passer carries on up the ice past the
  spot and the man it's for comes up behind him), waits up to a second more for the man to
  be behind him, and is left soft as he drives on; a stretch is hard (80 to 92 ft/s) and its
  man takes it going; a slot pass is hard and its man comes through the slot onto it; a
  backhand is off the backhand, the passer turning his shoulder first if the man's on his
  forehand; a give-and-go's return is short and soft. It's lifted over a stick only when it
  was called a saucer. Which side is a man's backhand depends on his hand (`stickSide`): a
  right shot's forehand is his right. Nobody shoots from behind the goal line unless the
  shot is six seconds overdue; a wrap-around comes round the corner a few feet wide of the
  post before cutting in, so the puck isn't dragged into the frame; a shot whose puck came
  off his stick in the wind-up is held while he gets it back, never handed to him from feet
  away; and a dump-in whose line has aired goes in from where he is once he's over the red
  line, not carried to its spot. The shot is the sim's `shotType` with its own wind-up. A
  one-timer is fed by a teammate, who waits in the stance and strikes it as the pass gets
  to his stick. A tip redirects a teammate's shot from out high, aimed at his blade where
  it'll be as it gets there and redirected when it reaches it. Either way the man who
  feeds it wears the name the booth gave him (`feeder` on the `shot` cue). Where the puck goes comes from the
  outcome: into the net for a goal, into the glove, the chest, the pad, off the post, wide,
  into a defender who drops to block it, or, on a breakaway, a save (below). A dump
  goes in from about where the sim had it: when the play joined with the puck well short
  of that (his own end, say), he carries it up first, since a dump from there would be
  icing and leave his side chasing it the length of the ice. It comes to rest where it's
  put (`W.dumpTo`): its drag counts only the ice it slides on, not the 10 ft it flies
  first. Settled as if it slid all the way, every dump stopped 10 ft past its spot, and one
  put in to the slot went round the back of the net and the shot came three seconds late.
  A save the sim marks `frozen` is a goalie under pressure: the two nearest attackers crash his
  crease as he covers it, the whistle goes and the draw is in that end. A save he holds
  with nobody on him he plays to a defenceman.
- *Rebounds* (sim v6 on). When the sim's next play is the putback off a save, a pad save or
  the post, the narrator marks the save's payload `reboundNext`, and the director keeps it
  live (`holdRebound`): the save leaves the puck in the slot rather than kicking it out at
  speed (`reboundRest`), the beat stays on but isn't busy, two of the attackers go at the
  puck and two defenders lean on them, and the between-plays game doesn't get it, so it
  isn't cleared up the ice. The putback, whose payload lands as its shot is called, starts
  from the crease. It waits up to fourteen seconds for a putback whose line was dropped.
  A shot that has to leave one is picked by where the puck ends up (shot.js `restFrom`,
  within `NEAR` of the crease), and one off the iron is struck at half to four-fifths speed.
  If it gets away all the same, the first attacker to it skates it back to the slot.
  Before this, the putback started wherever free play had taken the puck, often the
  neutral zone, and on sim v8 4% of all shots landed two to six seconds after their
  outcome was called; timed as it airs, it's now 1 in 700.
- *Faceoffs* line both sides up on the named dot with the two named centres on it. The
  linesman brings the puck in his hand: out of the goalie's glove (the goalie tosses it
  to him), out of the net, off the man who had it (he flips it over), or off the ice,
  where the nearest skater picks it up for him. He steps in once the centres are set and
  drops it as the drop line airs, never before. The winner draws it back to his defence.
- *Stoppages.* A beat that ends in a whistle (a goal, a frozen puck, a penalty, a fight, a
  scrum, a man carried off) carries `nextDot`, the dot of the draw that follows it, which
  the narrator reads off the next beat. On the whistle the beat stops play (`stopPlay`)
  and everyone skates to that dot while the booth talks, so the faceoff's own beat usually
  finds them set. A play that arrives before the puck is down waits for the drop
  (`D.queued`, three seconds at most, the draw hurrying) and keeps the time it arrived,
  so it catches up with its lines rather than trailing them. Nobody stands still waiting:
  a man at his spot loops slowly round it, the centres a stride back from the dot, until a
  couple of seconds before the drop. A stoppage with no dot (a man down on the boards, the
  end of a fight) hands the men to the sim, which has them coast to a stop and then keep
  moving, drifting clear of the other side; an injured man's teammates stay by him (`B.keep`).
- *Offside and icing* (as built 2026-11-15). The between-plays game plays to the NHL's rules,
  and a linesman calls them (`linesman` in `sim.js`); a play the director stages is the
  sim's and is never called. Offside: the puck goes into their zone with a man of the side
  taking it in already over the line, both skates past it. Carried in, it's called at once.
  Dumped or passed in, it's delayed: the linesman's arm goes up (`point`), it's waved off
  once every man of theirs is back out to the line or the puck comes out, and it's called if
  one of them touches the puck first. The other side carrying it back into its own end puts
  nobody offside. Icing: played from that side's half over the goal line untouched. It's
  hybrid icing, so it's waved off (`washout`) if one of theirs will win the race to it (a tie is
  icing), and a side a man short may ice it. On a call the director whistles, puts OFFSIDE or
  ICING up on the picture and runs a draw as its own beat (`W.onCall`, a faceoff with
  `local` set): offside at the neutral-zone dot outside the zone, on the side it happened;
  icing in the offending side's end, on the dot the other side's centre wants (his forehand).
  Neither is a penalty and the booth doesn't call them. A call is declined while any beat is
  on, and a payload that arrives before the puck's down is staged at once rather than waiting
  for the drop. The men play to stay out of both: nobody goes over their line ahead of the
  puck (a man left in the zone when it comes out hurries back to the line), the carrier holds
  up short of the line until the last man is out, nobody passes to a man over it, a dump-in
  waits until he's over the red line, a side a man short clears it the length, and a man
  pinned in his own end clears it off the boards, now and then the length of the ice.
  Measured over six games, it comes to about one stoppage per four or five minutes of free
  play, some 3 offsides to every icing. `scripts/shapes/rink-rules.mjs` holds each case.
- *Boards hits* happen on the far wall, where the glass is in shot, in the sim's
  `hitStyle`: shoulder, glass (which can break a pane), from behind, hip check, elbow.
  The man hit becomes a ragdoll, so where and how hard he meets the boards decides how he
  falls. The man hit gets to the wall a stride before the hitter commits, at whatever pace
  that takes from wherever he was. The hitter commits as late as he can and still arrive as the hit is called, and
  he skates at a point past the man rather than at him: aimed at the man, he'd ease up as
  he got there, as anybody does, and the hit came as much as a second late. The camera
  stays on the puck through it, as a broadcast's does: play goes on wherever the puck is,
  and about four times in ten the man with it gets rid of it just before the hit lands (a
  pass to a man of his, or a chip up the wall), so the picture goes with the puck. A hit
  out of the picture is run back at the next stoppage (see *Instant replay*). The picture
  goes to the man hit only once play has stopped for him: after the whistle for a man who's
  hurt, at once for a death. A man who is hurt stays down, with play stopped, until the
  injury beat comes.
- *Injuries* bring two medics out with a stretcher. A severed limb comes off at the hit.
- *Fights* drop the gloves on the ice, bring the camera in to a side-on close-up with a
  health bar per man, and throw the sim's exchange punch for punch. The ending is the sim's: a
  knockdown, the sweater over the head, or the linesmen. Both men skate to the box and the
  spare comes on.
- *A death* drains the colour out of the picture, silences the crowd, pushes the camera in
  slowly, and the players take their helmets off.
- *Penalties*: the referee's arm goes up and the whistle goes, and the man skates to the
  box. His side plays a man short until a play's strength says otherwise (`lineUp`).
- *The intermission*: everyone skates off, the linesman taking the puck with him, the ice
  crew take the nets off, and the Zamboni comes on through the gate in the end wall and
  does the whole sheet (see *The Zamboni* below). The booth's line that says the period is
  back carries a `resume` cue: the Zamboni is through its gate seven and a half seconds
  before it, and six and a half before it both teams come back on over the boards, so the
  opening draw finds them lined up.
- *Scrums* and *the pulled goalie* (he skates to the bench and a sixth skater comes on)
  each have their own.

`onLand` fires the moment the play lands and is when a held caption and any held card go
up. A payload with cues is the first line of a play called as it happens, so its line is
never held. A walk to the box or a stretcher on its way off outlives the beat that started it
and finishes on its own. Names go on bodies the
first time a payload mentions them, and the number comes from the name, so every viewer
sees the same sweater. The home club wears its colour and the road club wears white with
its colour as trim, which keeps two dark clubs apart.

**Only a stick, a skate, the boards or a net moves the puck.** Nothing steers it to a man.
Possession only passes within reach of the blade: `W.give(b)` on a puck more than 3 ft off
calls `W.collect(b)` instead, which makes him the man going to get it (`pk.home`), and the
man goes to the puck (`pursue` in sim.js). He skates to where he'll meet it
(`W.intercept`, which follows the puck's own slowing), flat out from far and at its pace and
a bit close in, through the spot rather than easing up short of it, and round a net by its
corners rather than into it (`W.aroundNets`; a spot inside the box he keeps off the frame,
a puck tight to the back of the net, is gone to by the box's nearest edge). Once it's in the
box his blade reaches
(`W.inReach`), or at his skates, he has it a moment later, and the moment only starts over
once it's been out of the box a little while, so a puck riding its edge isn't skated along
an inch off his stick or walked round his feet; a stick's length off to the side, his blade drags it in at the speed a stick moves a
puck. A caller that knows the puck is at the stick already
(the release, a tip, a catch) passes `force`. The carry leash and the skate keep-out are
speed-capped, and the carried puck rides the blade that's drawn, not a pattern beside it.

A pass is played to where its man will be when it gets there, to his stick the way he'll
be facing then: `whereIn` follows him skating to his spot and easing up at the end of it,
and `flightT` allows for the puck slowing on the ice. If it'll get to him there he skates
on as he was; if it won't, `meetPass` puts him on its path where he can be first. A man
nearly stopped opens up to it, and it's played no sooner than he can be turned to it: one
that got there first went by his side. A short pass is a soft one, a goalie drops one at
the feet of a man beside him, and two men side by side, or a man with the puck at his feet,
just hand it over. A pass that goes by its man is run down by whoever of his side gets
there first; one going by a man the play has busy elsewhere (a hit, a draw) is left to
slide. A carrier's own teammates give him room, and the man a pass is going to gets the
same: a spot in the lane ahead of the carrier moves to the side of it, and when they bump,
it's the other man who's eased aside. When any two of a side bump, the one eased aside is
the one lower in this order: the man with the puck (or a pass coming to him), a man the
play has going somewhere, a man playing his position. Anybody closing on a man square in his road goes
round him rather than shoving him along, except the man he means to hit or take the puck
off (`charging`). From a stop he counts as closing at the speed he means to go, so a
forechecker stood in front of a carrier doesn't hold him there.

The director plays nothing in a rush until the man it needs actually has the puck (a
`fetch` leg). If it's got away from him and a teammate can have it 0.9 s sooner, the teammate
goes for it and the play is his. When the puck is so deep that he can't get it and carry it up
in time, another man goes up by the red line (`B.outlet`) and the puck goes long to him as soon
as it's dug out, but only up the ice: a point shot's spot is a long way from a puck beside their
net too. Nor is it dumped in with the shot nearly due. A pass is led to where its man will be
(`whereIn`): straight ahead that's a formula, and for one turning, slowing or drifting it's walked
out with the same `skate` that moves him, so change how a man skates there and nowhere else. A loose puck with nobody on his way
to it gets the attacker who can be there soonest, 0.4 s on. A man early for a touch makes a play with the puck near its spot rather than
standing on it (see *Time on the puck* below). A dump is aimed at the next touch and bleeds speed to settle
there (`W.settleAt`). A shot isn't steered at all (*The shot*, below). The rink smoke fails on any step of the puck over
1.6 ft, any gain from beyond reach, and more than one rush pass in twenty going by its man.

**The shot.** Once a puck leaves a stick it's a loose object and nothing on the client touches
it. `flyPuck` (puck.js) gives it gravity, air, ice, spin and tumble, and takes it off whatever
is drawn there that instant: the goalie's pads, blocker, glove, chest, mask, paddle and skates, a
man's shins, skates and blade, the posts and the bar, the mesh, the boards and the glass. Each
material in `MADE` has its bounce, its grip and how crooked it can come off. The twine gives
where it was hit (`W.netDent`) and the drawn puck turns as the physics turned it. One that lands
on top of the net, or on the slope of the back, slides off it: a contact with the mesh pushes the
puck out along that face's own slope (`cageOut`), never back to where it was a step ago, which
hung it in the air for good. One lodged on the goalie slips down off him in 0.4 s (`pk.perch`), and
a blade in the way of a pass knocks it along the ice, never up: only a shot is tipped.

The server's outcome is advice. `W.shotPlan` (shot.js) works out where the puck and everybody
will be when it's struck, and tries shots at the speed that kind of shot goes: each one is
flown through the same `flyPuck`, against the goalie as he'd move for it, and kept if it ends
as the server said. So a goal is a goal because the glove was a tenth of a second late or he
guessed wrong, and a save is the pad that got there. It tries one a step through the wind-up
(`think`), so no frame pays for them all, then picks one of the good ones at the release (`pick`),
off the bar and top shelf before one that squeaks over. What differs between the plan and the
live rink (a man who turned, a stick that moved) is settled at the contact: `W.shotMeets` looks
for a way it could come off that part of him that still ends right. It looks at the touches it
planned too, since the man is seldom exactly where the plan had him, and for a goal it wants a
bounce that goes straight in: one that needed the man's other leg as well went wide when he moved it. It's handed the hit itself
(`come`, from `flyPuck`) and flies on from there, so what it looks at is what the live puck does:
worked out again a step later, a hit on a shin came off thirty degrees away. A goalie who has lost
his stick is still minding his net (`W.minding`); only a fight, a fall or the bench empties it.

There are three last resorts, and `W.advice` counts them: a man it can't come off right is let
through (`ghosts`), men in the lane are looked past (`cleared`), and a puck that would go in
when the server never scored is turned back at the line (`guards`). A new shape or material is
fine if those stay near zero, which `rink-puck.mjs` holds.

A shot's look is its style, `b.shotVar`, off `W.shotStyle`: how far he loads, how hard he drives
through it, whether he drops a knee, kicks the back leg or falls away, and how high he finishes.
The hips open first, then the shoulders, then the stick. `strike` in it is the point the blade
has to meet, which is how a one-timer is hit rather than touched. A shot that's running out of
time is thrown at the net from where he is, unless it's a goal or a block.

**Battles for the puck, and the booth calls them.** A rush that starts with the puck on the
other side's stick starts with a takeaway: the man closes on the carrier, who slows and
turns the puck away from him (`protect`); a moment's lean, a lift of the stick and a poke,
and the puck squirts off the carrier's blade toward him and he gathers it up. The narrator
calls one when the last play left the puck with the other side (they won the draw, or their
goalie caught this side's shot and played it on): `pbp.forecheck`, then `pbp.takeaway` on a
`takeaway` cue, which is when the rink pokes it loose. If nobody of theirs has it as such a
play starts, their best-placed man gets to the loose puck first and has it taken off him
(a `forecheck` leg), or, with it already on this man's stick, their nearest man comes at him
and loses the battle (a `challenge`); so does the man going for it, when this man beats him
to it. While the play has a man going at the carrier, his side's ambient forechecker plays
his position instead: two on him, the second only got in the first one's road. After a loose puck (a rebound, a block, a man knocked
off it on the boards) the booth says he goes in after it (`pbp.retrieve`), and the breakout,
or a takeaway from whoever got there first, comes as `pbp.breakout.on` airs on the
`fetched` cue. A loose puck in the middle of a rush (the `battle` and `dump` keyframes) is a
race between the man the booth names and their nearest man; when they get there together
it's a scramble, sticks on it and on each other and the puck kicked about between them, and
the named man comes out with it as the next line (`pbp.won`) airs. The rink smoke fails a
takeaway the booth calls that isn't a battle on the ice, or whose puck comes loose more than
0.6 s off its line. With the forechecker a long way off and the line close, the man with the
puck brings it up the ice to him, as a man breaking out does.

Nobody stands frozen in a battle, either. A carrier waiting on his next touch keeps his
body between their nearest man and the puck (`protect`) as he works it. Their ambient forechecker on a man the director is staging works round the
man and back with him, shoulder to shoulder, rather than leaning on him. A man chasing a
loose puck turns to it as he gets close, and takes it at his skates if that's where it is:
run onto it, two of them once stood on a puck dead in the corner for ten seconds.

Two men after one puck fight for it, whoever is moving them, a play the director is staging
or the play between beats (`battles` in sim.js). The man with it and the nearest man of
theirs within about 4 ft are a battle, and so are the nearest of each side within 4 ft of a
loose puck. The man after it gets down, his shoulder into the other man and his free hand
on him (`tussle`, which rig.js draws), and goes at it with his stick: a lift, a poke, a
sweep or a cross-check about every half second, each with its sound, and a cross-check by
the boards thumps them. The man with it shields it. Two centres taking a draw aren't a
battle. It's pose, gesture and sound only: where they skate is the play's business, and
none of it rolls the world's dice. (The man with it and the man on him used to stand a stick
apart, upright, until it came loose.) The rink smoke fails a game where two opposing men a
stick apart (7 ft) both stand still (under 1.5 ft/s) for more than five seconds, outside a
faceoff, a fight that's still on, or a death, and one where the man after the puck in a
battle is at it with his stick or shoulder in fewer than three samples in ten.

**Nothing teleports, and the live picture never cuts.** Every change of shot (a fight's
close-up, the Zamboni, a death's slow push in) is the camera's springs easing to it. Nobody
is put anywhere either: a man skates to where a play needs him, one coming on climbs over
the near boards by the benches (`overBoards`, the one place anybody appears), and the puck
is carried, passed, tossed or held. Between plays the linesman carries it in his right hand
(`pk.held` on an official), so it reaches the next dot when he does. An instant replay is
the one change of picture, and it is made behind a wipe: the league's band sweeps across
the screen with REPLAY on it, and the switch happens while it covers it.

The world is drawn between its last two 120 Hz steps (`W.alpha`, set by the view's frame
loop): each man from `x0, y0` to `x, y`, the puck from `drawn0` to `drawn`. So it moves
evenly on a screen at any rate rather than in uneven hops. The puck as drawn also can't
move faster than 150 ft/s, quicker than the hardest shot, so anything that moves the sim's
puck farther in a step is flown there over a few frames. The rink smoke fails on any step
of the puck over 1.6 ft, any man moving farther in a step than a skater can, anybody
appearing anywhere but the near boards, and any 60 Hz frame in which either camera moves
farther than its springs allow.

**The glowing puck.** A button on the picture (`.gdr-glow`) puts a blue halo round the
puck, about two feet across at any distance, and a comet tail behind it above 40 ft/s,
turning red at 100 (a slapshot or a one-timer), in the manner of the FoxTrax puck. Both
renderers draw it from `GLOW` and `glowTail` in `hud.js`; the arena draws the halo last,
over whatever is in front of the puck. It's a viewer's own setting, kept in that browser's
`localStorage` (`rinkGlowPuck`), and off by default.

**Positions and plays.** Between beats, and around whoever the director is scripting, the
men play their positions (`assignRoles` and `systemSpot` in sim.js). On the rush the
wingers are wide in their lanes and stay onside, the centre supports through the middle,
and the D trail. In the zone the D hold the points (a D carrying it walks the line), one
forward goes to the net, the nearest supports low and the third sits in the high slot. In
their own end the strong-side D takes the corner, the other holds the front of the net, the
centre covers low and the wingers take the points; through the neutral zone it's a 1-2-2.
Nobody stands on his spot: the point men walk the line, the man at the net works for his
ground, a defenceman boxes out a man parked in front of his net with a cross-check now and
then, and a winger covering the point stays a stride inside the man there as he moves.
Passing follows the zone, and each pass is called for what it is (`passPlay` in
`rink/sim.js`): back to the points, D to D and low to high in the zone, and the slot pass to
a forward open in front of their net with a clean lane; ahead to a winger through the neutral
zone, and the drop, when a carrier coming on to their line with a man in front of him leaves
it for the forward trailing him and drives the net; out of his own end, the stretch, long and
hard to a forward already over his own blue line. A forward with a man standing him up gives
it to the open man and goes into the space past him for the return, the give-and-go (more
often the better he passes). A pass to his off side is off the backhand, and a lane with a
stick in it is played over the stick. A man a play sends somewhere (the passer in a
give-and-go, the man who dropped it, a stretch's man going through) has `run` set, a spot
and an end time, and goes there flat out. A man going for a puck goes round a net in his
way, and to one dead against the frame from its clear side (`roundNet`). In a scripted rush, a touch goes to the man in that
slot unless he's out of the play (40 ft off), when the nearest teammate takes it and the
name the booth gives it. The booth calls up to five touches of a near-miss or a goal and
three of a routine chance, so the build-up is on air as well as on the ice.

**Breakaways.** A breakaway chance, or a goal the narrator stages as one (`gd.breakaway`,
about one even-strength goal in five), is a man in alone: from when he has the puck to his
shot he's nearer their goalie than any man of theirs. The sim's keyframes for one are an
ordinary rush, so the narrator reshapes them (`breakawayRush` in hockey.js, positions and
names only, no dice): the puck gathered in his own end, a long pass up to the shooter at
about the red line, and the sim's own shot. The booth gives the build-up a beat more
(`pbp.breakaway.build`), then calls the pass and the breakaway as one line
(`pbp.breakaway.spring`, on the pass's `node` cue and an `alone` cue), or about half the
time a stretch pass and then `pbp.breakaway`. On the ice their skaters press the puck in his
end and go no deeper than 22 ft short of where he'll take it, and he slips in behind the
deepest of them; a play that starts with the puck in their end has them clear it up the ice
first, and his side gathers it. The pass waits until he's a stride behind every man of
theirs (up to 4.5 s past its line), and he takes it in stride. Then they all chase him from
behind, losing ground, his own side trailing, and he's skating, not drifting, by the shot.
On the `alone` cue the rink puts up a BREAKAWAY banner with his name and moves the camera
in (`W.cam.drama`). The rink smoke fails a breakaway whose shooter never has the puck, has
it less than 40 ft out, or has a man of theirs nearer the goalie at any step from then to
his shot.

**A breakaway stopped is a save.** In alone, he shows the forehand a little before the
shot's time, the goalie comes out to him and drops, and he pulls it across the top of the
crease and shoots for the far post. The goalie throws himself across after it: for one
along the ice he stacks his pads against the post (`stack`), for one off it he lays out
headfirst with the glove or the blocker reaching (`dive`). Both lay him out in a third of a
second and get him back up over the last 0.6 s of the action (`layOut` in rig.js), so he
isn't stood up in one frame. The puck goes wherever it comes off him, a WHAT A SAVE banner
goes up once the save has been seen, and the shooter carries on past the net with a glove
to his helmet (`rue`). It used to be a poke check: the puck chipped back up the ice off his
stick before he ever shot. The rink smoke fails a breakaway stopped by anything but a stack
or a dive, or one that lands more than 1.2 s off its outcome line.

**Time on the puck.** A man with the puck and time on his hands makes a play with it. With
the time for the round trip, he gives it to an open man of his (14 to 36 ft off, nobody of
theirs on him or in the lane, and nobody the booth has a touch for still to come) and skates
to open ice across the spot and a stride up the ice, and that man gives it straight back
(`giveGo`). He waits about two seconds before he does, one with their man on him, and
never does it in a breakaway's build-up or when the rush has under 3.5 s in hand (`slack`:
the time to the shot's line, less the time to skate the touches still to come). Its passes
are short and soft, so one that goes by doesn't run the length of the ice, and if one does,
whichever of the two is nearer goes and gets it. A give-and-go still out when the touch is
due comes straight back, and the touch waits for it, two seconds at most. Between times he
works the puck across the ice and cuts back (`weave`): to a point on one side of the spot,
then the other, along a line across their nearest man, each turn back going the way that
undoes the last one, so his path is an S or a figure of eight. A point man walks the line
instead. No point is ever behind a goal line: there, the puck caught on the back of the net.
He used to curl round the spot: measured on two games, a third of the time anybody had the
puck was in a spell with a full circle in it, and the longest had four. The rink smoke fails a
game with more than eight spells past a turn and a half on one man's stick, with more than
15% of the time on the puck in a spell with a full circle, or with fewer than six
give-and-goes (it runs about 9 to 30 a game; with none of this it was 0 to 2).

Between beats the longer a man holds it, the more it costs him. Past a second and a half his
control drops a little every second (`control` in sim.js), which makes a stick check on him
more likely to win it; past two and a half seconds the next nearest man of theirs comes at
him too, from the goal side; and held a second with one of theirs within 6 ft he moves it at
once rather than waiting for his next look.

**Shots in stride.** Nobody parks on his spot and waits for his line. A shooter early for it
makes a play or works it across in front of the spot (above), comes
through it as the shot is called and keeps skating through the release; a slapshot's man
glides into his. The one-timer man drifts off his spot and glides through it as the pass
comes, which is never quicker there than his swing takes to come through; the man waiting to tip a shot works the top of the crease and lifts the stick of the
man boxing him out, and a wraparound loops behind the net until it's time to come round.
The rink smoke fails a game whose median wrist, snap or backhand is let go under 6 ft/s, or
where more than one shot in twenty comes after a second under 3 ft/s.

**Instant replay.** [replay.js](../client/game/js/panels/rink/replay.js) keeps the last ten
seconds of what the renderers draw, thirty times a second: every man's joints and kit,
the puck and its tail, the loose gear, the lamp. It keeps nothing of the sim, so a replay
can't change anything; the world plays on underneath it. On a goal the booth says
`pbp.replay.start` ("Here's the replay.") on a `replay` cue, then talks the goal through in
a replay's own words: how it was made, the shot, the goalie or the strength (the pools are
in [bsm-format.md](bsm-format.md#hockey-sport-hockey)). The credit after them carries a
`live` cue, and the director runs the replay from the one cue to the other, so only the
replay's lines are said over it. The clip is about four and a half seconds before the
goal and a moment after, slowed to between 0.4 and 0.75 of real speed to fill that time;
a payload with no `live` cue gets the last five seconds at half speed. The renderers draw
the replay's stand-in world, interpolated between frames, through a camera of their own at
ice level (`replay` mode), letterboxed with a REPLAY bug. It goes in and comes back behind
the wipe, and a new play stops it. The rink smoke checks every goal's replay starts, plays
sound frames, draws, and hands back within half a second of the `live` cue.

**A hit the picture missed is run back.** The live camera stays on the puck, so a hit away
from it can happen out of shot. As a hit lands the director asks whether the man hit was in
the picture (`inPicture`: the live camera as a renderer last drew it, which the renderers
leave on `W.view`, or with nothing drawing, as in the smoke gate, the framing the camera is
heading for). A missed one is kept (`replay.save`: the frames from 3.2 seconds before it to
1.2 after, the frames themselves, since a frame never changes once taken). A hit in the
picture, a death or a later hit forgets it, and so do a goal and a new period. The booth
brings the latest hit up at the next stoppage, at the next draw or at the injury it caused
(`pbp.hit.recall` and `.hurt`, on a `recall` cue), and as that play starts the director runs
it back behind the wipe (`replay.play`): at three quarters speed or slower, the replay's
camera on the man hit rather than the puck, with `HITTER ON VICTIM` on a bar under the
REPLAY bug. A draw that brings a hit up keeps its drop line, and the replay is over before
the puck is dropped: a draw short of time shows less of the run-up to the hit, and one with
under 2.5 seconds to spare shows none of it. (Started on the whistle instead, a quick draw
cut the replay off before the hit.) The rink smoke fails a game with a step of a hit before
it lands where the camera is off the puck, a hit replay that starts with play going on,
without a `recall` cue, off the man hit or without the hit in it, one still up as a puck
drops, and a hit the booth brings up that the rink kept and didn't run back.

**Motion.** A skater leans into acceleration and sits back under braking (`b.accel`), and
banks into a turn by his speed times his turn rate. Each skate's blade points the way that
foot is travelling, so a push goes out to the side and back on its edge while the glide
foot carries his weight. Stride rate (`cadence()` in rig.js, which the sim also uses to
step `b.phase`) climbs with effort while he gets up to speed and settles once he's there.
A hard stop at speed turns him side-on with both blades across his line and throws snow
off the edges (`W.snow` into `W.spray`, drawn by both renderers). Up close (GLASS 2's
`detail`) a man has gauntlet gloves with finger rolls and a thumb, a ridged helmet with ear
guards and a chin strap, shoulder caps and elbow pads under the sweater, a stripe down the
pants, a tongue and tendon guard on the skates, a curved blade, and a shoulder yoke on the
jersey; a goalie has a trapper.

**Every man shoots one way.** Two in five shoot right, chosen from his name, so every
viewer sees the same man shoot the same way. A right-hand shot is the left-hand rig
mirrored (`mirrorOf` in rig.js) with the joints swapped back, so joint 6 is always his left
hand. `bladeLocal` mirrors the blade with him and the sim's carry leash follows it.
Officials and medics are never mirrored. The gloves close round the shaft: `gripFrame` in
arena-mesh.js lays the knuckles along it with the back of the hand out. `footFrame` in
util.js stands each skate on its edge under the shin, and the 2-D figure and the mesh both
build the boot from it.

**A shot goes through the puck.** The blade comes back on the wind-up, through the puck in
the next tenth of the shot (`SWING`), and out to the follow-through. A wrist shot,
backhand, wraparound or pass carries the puck on the blade through the wind-up
(`sweeps()`); a slap shot, one-timer or snap shot lifts the blade, leaves the puck lying
and comes down on it. `releaseAt(type)` is the one
place that says when a shot or pass leaves the stick, and the director, the sim's own
passes and its dumps all release on it. The goalie's stick is a fixed 2.45 ft from glove
to heel and stays on the ice; his butterfly drops fast and comes back up slowly. A replay
interpolates the joints and then puts the stick back at its length off the top hand.

**A shot leaves a tail.** `W.shoot(from, tgt, spd, type)` starts `pk.tail`: the puck's
last fifth of a second of flight, faded by speed. Both renderers draw it as a faint slate
streak (a white one vanishes on the ice), strongest at the puck and strongest of all on a
snap shot (`TAIL` in sim.js: snap 1, slap 0.75, one-timer 0.7, wrist 0.5).

**The camera never yaws or rolls.** It pans, climbs, tilts and zooms, so every screen row
is a line of constant depth across the sheet and the whole ice texture maps to the screen
with one `drawImage` per row. It lives in `camera.js` so both renderers frame a shot the
same way; `matrices()` writes it out by hand for GL, mirror included.

**The broadcast framing is NHL 99's.** High on the near side and close (44 ft back, 38 on
a breakaway, so the players are big), panning with the puck and leading it well ahead the
way it's going (three quarters of a second of its travel, up to 28 ft). When
the play is within about 60 ft of a goal line, or the director says a shot is coming
(`W.cam.net`, set when a rush reaches its shot leg and cleared when the beat ends), the
camera widens and slides until that net is in frame with the puck, and with a shot coming,
the ice a few feet either side of it too, where one that misses goes. That framing is solved,
not guessed: given the points that must be seen (the action, and the net when it matters),
it slides across the ice and pulls back, up to 140 ft for a shot from centre, until every
one projects inside the picture for the screen's own aspect ratio. Every number follows
its target on a critically damped spring, on real time (`camera.update(w, h, now)`), so it
starts and stops without a jolt and keeps moving through a hit-stop. The rail view widens
its lens for a net in its zone and rises to the broadcast framing whenever a shot is
coming. The rink smoke runs its own camera at 60 Hz in both views and fails if any shot is
released, or arrives, with its net or the puck out of frame; the old camera missed the net
on about 300 shots a game.

Player motion is eased too: a skater turns into a new heading rather than stopping dead
on it, two men who bump are eased apart over a few steps with their closing speed taken
off, and a man pushed out of a net slides out. Fighters skate in to square up. The view steps frames that arrive within 4 ms of the running average as
the average, so vsync jitter doesn't make the 120 Hz world alternate one step and three. Its modes are broadcast, zoom, push (a goal), fight, death,
and the Zamboni's time-lapse, a locked-off shot of the whole sheet from high up, solved for
the screen's shape the way the broadcast framing is. `renderer.view = 'low'` puts the
broadcast framing on the rail just inside the near glass at head height, which is where
the reflections show best.

**The ice keeps the game.** It is one canvas, and things are painted into it as they
happen: every skate stroke traced from where the blade actually is, a fan of snow at each
hard stop, rubber where the puck hits the wall, blood, smears where a body or a limb slid.
`ice.wear` climbs as the sheet is cut up. The renderer reflects the whole scene through a
mirrored camera into a half-size canvas, which softens it, and fresh ice gives back much
more of it than a worn sheet does, so the reflections dull over a period. The dasher ads
hang upside down in the ice too.

**Two renderers.** The view tries [gl/arena.js](../client/game/js/panels/gl/arena.js) first
and falls back to `render.js` when there's no WebGL2, a shader won't build, the context is
lost (the canvas is swapped for a fresh one and the 2-D renderer carries on), or the caller
passes `renderer: '2d'`. The 2-D renderer paints each man as a few hundred gradient paths,
twice with his reflection, and dropped frames on big hits. The arena draws the same world as
lit triangles with a depth buffer:

- Bodies are meshes from `arena-mesh.js`, rebuilt every frame from the 21 joints with
  `figure.js`'s proportions: about 1,000 triangles for a man at broadcast distance and
  2,000 close up, where the cage bars, ear guards and blade tape come in. Each jersey is a
  slot in one 1024² atlas (number and name on the back, crest, hem stripes, blood), painted
  once per kit, number, name and blood level.
- A head is the street figures' generator's ([street-figure-heads.md](proposals/street-figure-heads.md)):
  actor-head.js's skull, ears and hair at one of its three levels by the head's size on
  screen, with a face from actor-faces.js's atlas tinted with the man's skin, hair and
  eyes. The body leaves a record (a matrix, the level, the face, the blood) and
  `arena-heads.js` draws it, two small indexed draws a head, lit the way the bodies are; the
  helmet, open at the face, the cage and the visor are built round it. A face comes off the
  name (`faces.js`), so Lindqvist has the same one every night, in the replay too; nobody on
  the ice gets a makeup layout, and the layouts lean to stubble and beards. A severed head
  keeps its face, and the heads are in the reflection.
- A keeper wears a mask, not a helmet: a shell moulded round the generator's head (its reach
  in every direction from the middle of the skull, padded and smoothed), open in a cat-eye
  with a black cage across it, a cup under the chin, a backplate and a clear throat guard.
  The shells have their own texture, four cells of 512 x 256, mipmapped because a mask is
  often small on screen, and their own batch drawn with it. A cell holds one club's art
  (`club.mask`, painted with `paintLayers` from `club-crest.js`) with his number on the
  backplate; the least recently used cell is given up for a new keeper. A club with no
  mask art gets a plain design in `maskColours`: blades swept back from the cage, a
  stripe over the crown, the crest on each temple.
- The ice is the same painted canvas, kept as a texture. `textures.js` lists the 125-texel
  tiles each mark touches (`ice.dirty`), and the arena re-uploads only those.
- The reflection is the boards, the props and the men drawn again through `matrices(C,
  true)` into [gl/mirror.js](../client/game/js/panels/gl/mirror.js)'s half-size target. The
  ice shader reads it back at its own screen position, stronger at grazing angles and on
  wet ice, and works out the five light banks' highlights per pixel, so they streak towards
  the camera the way they do on television.
- The lamp, its red wash, the vignette and a death's darkening are one full-screen pass. Mourning desaturates in every shader. The HUD text is a 2-D canvas
  (`.gdr-hud`) over the WebGL one, cleared and left alone while there's no HUD.

The frame governor in `gameday-rink.js` steps through the renderer's own `rungs`: for the
arena, resolution, then the mirror's size, then the men in the reflection.

**The gates.** Each end wall has a doorway at the Zamboni's gate (`GATE_Y`, nine feet wide) with a
pair of doors in it, boards below and glass above like the wall (`buildDoors` in arena-mesh.js; the
2-D renderer draws the wall whole). They swing out away from the ice when the Zamboni comes within
26 ft of the gate or a crewman within 14 ft, and shut behind them, on the Zamboni's time-lapse while
it's out (`W.doors`, `stepDoors` in sim.js). The boards the puck plays off are whole: the doorway is
only drawn. The Zamboni waits for the officials to be off the ice as well as the teams (or seven
and a half seconds), and the linesman goes off without the puck if he hasn't got it in four:
skating off with it behind the machine, he cut the fresh ice.

**The Zamboni.** Ken Raven drives it (`content/npcs/npc_slush_raven.json`, rinkside at
Golden Goose Gardens), and the booth names him as it comes on. First the ice crew, two men
in navy, come in through the gates in the end walls and slide each net off its pegs and out
(`W.netsOff`); the Zamboni waits for both. Its pattern ([zamboni.js](../client/game/js/panels/rink/zamboni.js))
is a real one: in through the gate in the left end wall (`GATE_Y`, clear of the net), the
middle in four ovals 28 ft across, each a strip nearer the near boards, then a lap inside
the boards and one strip out a lap on them, then back along the far boards and out the way
it came. Every strip overlaps the last by about five inches, and `coverage()` proves every
square foot inside the boards is covered. The path is straights, arcs no tighter than 14
ft and smooth lane changes; the rear axle follows it and the machine points along it, so it
turns as a wheeled machine does. Its speed is a driver's: 11 ft/s on the straights, slower
through the turns by how tight they are, eased up from a stop and down to one, walking pace
through the gate. The sheet takes about five and a half minutes of that (`zamboniTime()`).

Every night the machine wears Ken's livery ([livery.js](../client/game/js/panels/rink/livery.js)):
black with purple bands and gold trim, and a graffiti piece down both flanks of the tank, a
gold "Ken" tag over purple RAVEN with a gold crown on the R and a raven perched on a branch
across a gold ring. It began as his Cup final piece and stayed: Cup payloads still carry `cup: true`, but the
director now sets `W.cup` on every game, and both
renderers read it: render.js lays the piece's canvas on the flank, and GLASS 2 has it in
the lettering texture under ICE CREW (`ZAMBONI_LABEL`).

Cup final night has a version of its own. Every play's payload in the final says `cup`, and the
director keeps it as `W.final` for the game. The tank goes royal purple, the bands and the tank's
lid gold, the trim and the rims chrome (`CUP_NIGHT`); the piece is the gold one, the letters in
gold leaf with confetti in the overspray and a CUP FINAL ribbon under them (`paintLivery` with
`final`, the second piece in the label texture); a two-thirds replica of the Cup rides on the
lid (`buildCup` with `k`); and a pennant in each finalist's colour flies off the roll hoop. The
2-D renderer has the colours and the piece, but not the Cup or the pennants.

A break is six and a half minutes on air (`BREAK_MS` in [hockey-pacing.js](../plugins/broadcast/sports/hockey-pacing.js)),
so a seat in the stands (`zamboniReal`) watches the whole sheet done at a driver's pace, sped up
only if a short slot's break can't hold it. The booth's lines are spread through the break with
silences between them (`gaps`, `wait` nodes), the sign-off last. The time comes from the
post-game tail first and then from the play, and 30% of a short slot is the most breaks
can take. The break before overtime stays as long as its words, so that one is sped up in the seats too. A viewer who joins a break is told how far in it is (`aired`) and finds the machine
as far round as it would have got.

It's the one machine. It doesn't come through the gate until Ken has walked to it, climbed on and driven
it out of the bay (`CREW_OUT_S` in director.js, the sum of `CREW.walk`, `climb` and `drive` in
`client/shared/stadium.js`, the same clock plugins/stands crew.js plays in the bay), so a viewer never sees
it parked in the bay and out on the ice at once. The broadcast shows it at a driver's pace, as the
seats do: no time-lapse. The director speeds it up only when what's left of the break can't hold the
sheet (ten times over for a payload with no `resume` cue, which has no time to fit to), and a
TIME-LAPSE bug shows only above three times over. The camera holds a locked-off shot of the whole sheet. Everything about the machine runs on its own clock, `dt × lapse`, and so
does the water freezing behind it, which carries on at that rate after it's gone until the
last strip has set. Whatever is left lying in its path (a stick, a glove, a limb) goes in
under the front of it. Its conditioner paints a clean copy of the sheet back over the strip
it swept since the last step, so the lines and logos survive, and leaves a wet mask the
renderer draws as darker, glossier ice. As it goes off it has the crew put the nets back
(`W.netsOn`). The period starts on dry ice with nothing on it: `ice.markedFeet()`, the
square feet still carrying a mark, is none. Called off early (`W.zamboniOff`, the period
back before the break said), it lifts the conditioner and drives to the nearer gate.

In the first break, with comic replays on, the broadcast leaves the time-lapse for about 30 s to
thank Ken in a comic: six live shots from a camera on the ice riding with the machine, Ken waving
in two of them, each held as a printed panel, then all six as a "Thank you, Ken!" page in
Rinkside Comics, with confetti; on Cup final night some lines change to say so
([rink/ken-comic.js](../client/game/js/panels/rink/ken-comic.js); details in
[comic-ink.md](proposals/comic-ink.md#ken-raven-the-intermission-comic-as-built-2026-11-14)). The
machine runs at a lapse of 1 for the shots and catches up after, so it's through its gate when it
would have been.

**Things that trip people up.**

- `W.script` belongs to the director. Ambient hockey stands down while `W.puckScripted`
  or `W.frozen` is set.
- Kit colours must be hex. `figure.js` shades them with `parseInt`. That holds for a club's
  authored kit and its bands too.
- Nothing may move a man farther than he could skate, or the puck farther than it could
  travel. A man who has to be somewhere skates there, one who has to come on comes over
  the boards (`overBoards`), and the smoke fails anything else.
- Anything that changes what a body's `x, y` measures moves `x0, y0` with it. A man
  knocked down is measured from his hips (the ragdoll's root) from then on, which can be
  most of a foot from where he was skating, so `W.knock` shifts the step's start too;
  without that the between-steps drawing showed him jump as he went down.
- A beat that stops play passes the payload's `nextDot` to `stopPlay`. Without it the
  men coast to a stop and the faceoff's beat has to bring them all the way to the dot.
- Cosmetic randomness is seeded from the payload. A `rand()` call added to the sim to
  decorate a beat replays the whole season with different results. Snow and other
  particles draw from `fxRand`, a stream of their own.
- The rig is a pure function of a body's state and the time. What it eases from frame to
  frame (the blade, the goalie's butterfly) is cached on the body keyed by `T`, and it never
  calls `W.rand`. New joints go on the end, from 21.
- A director callback scheduled with `at()` outlives the leg that scheduled it. Check the
  leg is still current before acting, as the pass does (`leg !== pass`): a shot called
  in the moment before a pass leaves takes the leg over, and the passer keeps the puck.
- The heavy modules (`textures.js`, `render.js`, `gl/arena.js`) load on first mount, so
  tv.js's import of the view stays cheap.
- A new kind of mark painted into the ice has to `touch` its tiles, or the GL sheet goes
  stale while the 2-D one is right. `arena-smoke.mjs` checks each kind. It also has to
  `markFt` the feet it lands on, or the sheet reads fresh with the mark still on it.
- Moving the Zamboni's pattern means running `coverage()` (the rink smoke does): an oval
  pulled in from the ends by three feet leaves strips of old ice in the corners. And it
  doesn't come on until `W.netsOut()`: a net on its pegs is in the way of both laps.
- Don't upload a canvas sub-rectangle with `UNPACK_SKIP_PIXELS`/`ROWS`. It's in the WebGL2
  spec, and headless Chromium on SwiftShader ignores the skips: every tile arrived as the
  sheet's top-left corner. The arena copies a tile into a small canvas first.
- Don't clip twice in `resurface`. The rink's rounded clip intersected with the strip's made
  Chromium erase the whole sheet, on both renderers. The clean copy is transparent outside
  the boards, so the strip's clip alone is enough.
- The reflection leaves the crowd out, treads included: dim stands under a lit sheet read
  as stripes, not as a reflection.
- The arena draws with no face culling. The mesh builders don't keep one winding, and the
  lit shader lights whichever side faces the eye.
- The helmet is placed for the generator's head (`HELM_C`, the opening and the brim in
  `arena-mesh.js`), and the cage and the visor hang from its brim (`faceRad`). Move any of
  them and run `arena-smoke.mjs`: it checks the skull and every haircut clear the shell and
  the face is behind the cage. A quiff stands out of any helmet, so under one it's drawn
  cropped.
- The mask is moulded to the head itself (`maskProfile` in `arena-mesh.js`), so a change to
  actor-head.js's skull or haircuts changes the mask; the smoke casts a ray from the mask's
  middle through every vertex to check it still fits. Its opening has clean edges because
  the shell's grid is bent to it (`maskDir`); a grid cut across leaves a stepped edge. A
  keeper's long hair is tucked in, since the backplate sits close.
- The clubs' mask art is drawn in the engine's flattening. Change `maskUV`, the opening or
  `MASK_EL_MIN` and every club's mask moves on the shell: rerun
  `build-cphl-clubs.mjs`, which imports them, and look at the masks again. Its `--check`
  gate fails until the row is rebuilt.
- If the head program won't build, the arena keeps going with the old primitive heads
  (`o.heads` is null and `arena-mesh.js` makes its own); only a failure in the others sends
  the view to 2-D. The 2-D renderer never had the generator's heads.

**The booth calls the rush.** `describeRush` in [hockey.js](../plugins/broadcast/sports/hockey.js)
reads the possession keyframes into one sentence, which rides the payload as `rush` and
shows as a quiet line under the caption when the box is tall enough. The spoken call is now the touch-by-touch
lines above, read off the same keyframes and names, so neither can disagree with the
picture.

**Passing plays, one-timers, and dropping back.** Each rush pass is read off its two
keyframes (where the passer last had it and where it's taken), in feet the way his side
attacks. It's called a drop (`pbp.pass.drop`: a few strides back, within about 25 ft),
back out to the point (`.back`: farther back), long up the ice (`.stretch`), into the slot
from outside it (`.slot`, when the receiver's `{where}` is the slot or the high slot),
across it (`.cross`, or `.backhand` about a quarter of the time), lifted over a stick
(`.saucer`, now and then, for a long one or one across), straight back to the man who gave
it once he's gone on up the ice (`.give`), or a short one (`pbp.pass`). The kind rides on
that touch's cue as `pass`, and the rink plays that pass. A goal's replay walks the last
pass by its kind (`pbp.replay.pass.<kind>`). The keyframes work a puck down low
and back out to a point in about one rush in eleven: `synthPossession` sends the touch
before such a pass deep along the wall, off the rolls it already makes, so no result moves.
`rollShot` reads the touch before the shot's own keyframe; it used to read the shot
itself, so no one-timer or tip was ever rolled and a wraparound hardly ever. A breakaway
is never one: a man in alone has nobody to feed him. A one-timer
or a tip is always called as one, naming the man who fed it when there is one
(`pbp.shot.onetimer.fed`, `pbp.shot.tip.fed`; `{feeder}` is the goal's assist, or the man
the rush left with the puck), and the `shot` cue carries his name for the rink. A loose
puck the other side's shot left in his own end is called as him dropping back for it
(`pbp.retrieve.back`); in theirs, he goes in after it (`pbp.retrieve`).

**Nothing calls a goal before it goes in.** A goal's beat carries the score after the
goal, so the narrator gives the rush and shot lines a bug with the score before it
(`scoreBefore`, also on the payload). The rink header shows that score and the strip reads
LIVE until the director lands the play (`onLand`); then the header takes the goal and the
strip names the result. Both smoke and regress check it. In a box too small for the strip,
the header alone keeps the rule.

**The booth sells the play.** The call is written the way real play-by-play is: who, where,
what, with the puck carrier placed on the ice (`{where}`, off the keyframe the rink plays) and
the verbs varied, building to the shot, and the goal one short burst (see the hockey section of
[bsm-format.md](bsm-format.md#hockey-sport-hockey)). Every line also carries `excite`, from -1
(grave) to 1 (a goal), off the pool it was picked from (`EXCITE` in `hockey-narrator.js`;
overtime and a Cup final add a little to the play and nothing to the grief). It rides the
`say` node and the `broadcast` message, and tv.js hands it to the voice, so Read Aloud and
Rinkside speak a breakout calmly, a shot higher and quicker, a goal at full cry with the word
held, and a death low and slow. See [Selling a line](systems-procedural-audio.md#selling-a-line-excite).

**The booth has its own voice and says the names right.** The script's `@voice` (here no ring
modulator and no drive) and `::say` pronunciations (the surnames no dictionary carries) ride
the row as `sports_pools.voice` and `sports_pools.say`. Each `say` node carries the voice and
the entries for the words in its line (`sportsLexFor` in [rng.js](../plugins/broadcast/rng.js)),
the `broadcast` message carries them as `voice` and `lex`, and dispatch bundles them with
`excite` into one delivery that tv.js hands to `AudioEngine.speak()`. The goal call is written
drawn out ("He SCOOOOOOORES!!!"), which the voice holds for its letters; see
[Drawn-out words](systems-procedural-audio.md#drawn-out-words). The booth's `@voice` also
carries `vs=1`, so a matchup written with an en dash ("Wharf Rats–Warlords") is said "Wharf
Rats versus Warlords" (`readMatchups` in audio-engine.js); for any other voice the dash is a
pause. The broadcast regress fails a line that names a `::say` word without its entry and a
row that has drifted from the script.

**A period is under way when its first draw is won, not before.** No intro or period-start
line says play has started. `pbp.period.go` ("And we're under way.") follows the win line of
a period's opening faceoff, and the period-start line carries the `resume` cue that brings
the teams back out. The 1st period has lines of its own (`section.first`, and
`pbp.period.first` before the drop), since nobody has been off the ice and there has been no
Zamboni; `section.start` and `pbp.period.out` are for coming back from an intermission.

Branding lives in [cphl-brand.js](../client/game/js/panels/cphl-brand.js): one mark, drawn
by the score bug, the full-screen graphics, the rink header and the idle screen. The TV has
one way into a 3-D picture, the **3D** button: during a game it opens that sport's view (the
rink or the park), and otherwise it puts the show on its set (`_paintStageBtn` in tv.js). The
old sport-marked Gameday toggle is still in the markup but is never shown.

[scripts/shapes/rink-smoke.mjs](../scripts/shapes/rink-smoke.mjs) runs in `pretest:regress`, as two gates, one game each (`rink-smoke.mjs 37`, at sim v1, and `rink-smoke.mjs 289`, at v5), side by side; run bare, it plays both.
It isn't timed as the game airs: it runs each play to the end and then the booth's lines
for it, so free play gets the length of those lines again between one play and the next.
[rink-onair.mjs](../scripts/shapes/rink-onair.mjs) is: one game at the newest sim version, every line for its
hold and every payload as its line comes, checking that each shot lands as its outcome is
called, that no play is replaced before it lands, that a shot struck as a goal goes in off that
shot, and that every putback finds the puck still round the net.
[rink-puck.mjs](../scripts/shapes/rink-puck.mjs) holds the puck's physics and the adviser: no
energy from nowhere, nothing through the iron, the twine or the glass, nothing left lying up on
the net, every shot struck in the live rink ending as it was called, the last resorts almost never used, a look ahead from a contact
seeing the hit itself and leaving it alone, a goalie with no stick still making the save, a goal
off a man who has shifted still going in, a puck landed on the goalie coming down off him, and the
drawn blade at the puck as it leaves. `--report` prints what each outcome came off, and `--n 45` plays more.
It plays two real games (the sim and the narrator, slots 37 and 914, which between them
emit every beat type) through the view over a hand-cranked DOM, clock and canvas
([rink-dom-stub.mjs](../scripts/shapes/rink-dom-stub.mjs)). It checks that every beat
resolves, every goal goes in and no save does, the faceoff is taken on the named dot by
the named centres with the puck dropped from the linesman's hand (three in four as the
line airs), a fight's loser ends with nothing left, a man carried off is gone, a death
stops the building, the pulled goalie leaves an empty net and a sixth skater, and the
Zamboni has the nets off, leaves no marked foot of the sheet and is gone through its gate before the teams come on, the puck going down on dry ice with the nets back on. Its pattern covers every square foot. A pass
is lifted only when the booth called a saucer, and a one-timer or a tip is struck within
1.2 s of the pass (or the shot it redirects) from the man the booth said fed it. A
breakaway's shooter is nearer their goalie than any man of theirs from when he has the puck
to his shot (slot 37 has four), shots come off the move, and no two opposing men stand still
a stick apart for over five seconds outside a draw, a fight or a death. Nothing
teleports: not the puck, not a man, not the camera. It proves the view runs
and agrees with the sim, not that it looks right. The stub has no WebGL, so it drives the
2-D renderer.

[scripts/shapes/arena-smoke.mjs](../scripts/shapes/arena-smoke.mjs) covers what the arena
stands on without a GPU. `matrices()` matches `P` to a hundredth of a pixel in every camera
mode, both views and two screen shapes, and so does the mirror against `P(x, y, -z)`. Every
body state (ragdoll, missing an arm, a leg or the head, gloves or helmet off, jersey over the
head, visor) builds finite and inside its triangle budget, along with limbs, debris, nets,
the Zamboni and the stretcher. Each body leaves one head record (none with the jersey over
it or the head gone), its matrix a rigid map, its face never a makeup layout and the same for
the same name; the helmet's fit is measured against every haircut and the cage against the
face, and so is the keeper's mask, at both levels, with its paint kept inside its cell and
its shell in the masks' own batch. Each kind of ice mark lists its tile. With no WebGL2,
`createArenaRenderer` returns null rather than throwing. The broadcast regress checks every
club's mask: its colours in hex and every layer's path in what Path2D reads.

### Sound banks

`sfx-catalog.js` folds in **banks**: a separate file authoring a themed preset set in the
catalog's own shape (`client/shared/hockey-sfx.js`, 49 CPhL presets under group `hockey`).
Folding them in is what makes them dev-panel editable and `interface_sfx`-overridable. The CPhL's
sound, its event table and its crowd bed are in [systems-hockey-sound.md](systems-hockey-sound.md).
**Load-order contract: a bank's `<script>` must come BEFORE `sfx-catalog.js`** in both
`client/game/index.html` and `client/devpanel/index.html` — otherwise the bank still
plays but the dev panel can't see it.

### Reading the league from outside (`broadcast.getNextOnAir`)

Two small lookups serve the tablet's Sports screen: `broadcast.slotWhen` (a slot's in-game
date, hour and how many days off it is) and `broadcast.getClubLook` (each club's authored
colours and scorebug abbreviation).

Two read Actions serve anything that wants league data without touching the sim:
`broadcast.getTeamCard` (a club's form + when they're next on) and
**`broadcast.getNextOnAir`** — *the one game the schedule puts on next*, optionally
narrowed by `{ sport }` or `{ team }`. It walks forward from the current slot over
every channel's sports playlist items, clearing **both** gates a real airing clears
(the script's `airSlots` hour, or for a slate item the slate itself, **and** the item's
day mask, with day-of-week advanced per slot), and returns the first match. Query-free — grids, season and clock are all
in memory — and only the matching slot is ever simulated, which is what makes it
safe on the tablet's home screen (the Sports home widget is its only consumer).

**Both obey the spoiler rule, and it is the load-bearing constraint here.** Every
game is a pure function of its slot, so a future fixture's final score is already
computable. An upcoming game therefore returns matchup + airtime with `awayScore`/
`homeScore` **null**; a game currently on air returns the score *as far as the
play-by-play has been called* (indexed off the same shared clock the graph walker
seeks by, over `SPORTS_GAME_FILL` of the slot); past that point it's `FINAL`. If you
add another consumer, keep this — the whole sports system exists to make watching
the broadcast worth doing.

### Rebuilding the show from its script

`data/scripts/hockey.bsm` is the source of the show. `node scripts/content/build-cluster-puck.mjs`
recompiles it into the broadcast and graphic rows under `content/`, so the file in git and
the shipped row can't drift. It writes no playlist row: airing is KSAB5's slate row.

---

## Studio Sets Are Rooms

A studio set with a `zone` is that room, for anyone standing in it. When you walk into a room a set claims, the client asks `room_set` and the broadcast plugin answers with the set and the people on its floor ([roomSet](../plugins/broadcast/sequences.js) and `roomSetFor` in the plugin). [room-studio.js](../client/game/js/panels/room-studio.js) lays the TV's live stage ([tv-stage.js](../client/game/js/panels/tv-stage.js)) over the room: the set, everyone in the room on its marks, and a cut to whoever speaks. The client asks again when somebody comes or goes, so the cast walking in for a show take their marks.

- **A show staged there is performed there.** Its lines are said in the room (the script's `@location`), the bubbles voice them, and the set cuts to the speaker, moves their mouth and acts out an emote line. While a show is on, its cast come first and its host takes the first mark, as on the TV.
- **Where two sets claim one room**, the room shows the set of whatever is airing there, else the one whose `uses` has `default`. KSAB-TV's main floor is the morning couch, the talk set and the Tonight Show's own set, and shows the talk set between shows.
- **A set made for a show is that show's.** `stageSet` matches a room only among the sets with no `broadcasts` (then by `uses`: this kind of show, then `default`), so another talk show staged on the main floor gets the talk set, never the Tonight Show's. The graphics cache has no order, so before this the first set claiming the room won by chance.
- **Other episodes use it too.** Any broadcast whose script says `@location <the room>` gets the room's set on the TV's 3D view (`stageSet` matches the zone) and is performed on it.
- **A stage in the channel's own building is wired.** `_uplinkOk` treats a room on the studio's interior map as cabled to the gallery, so it needs no portable deck. It still needs cameras in the room (`media_cameras` rows and their `broadcast_camera` furniture).

**Sound Stage B** (`zone_ksab7_stage_b`) is the first: west of KSAB-TV's main stage, dressed as Neil McManistan's basement (`set_neil_basement`), with three cameras, its own power row and a light. *You're Not Gonna Believe This Shit* is staged there.

**The Tonight Show** has its own set on the main floor (`set_tonight`, `broadcasts` its broadcast), drawn while it airs on the TV's 3D view and in the room. A walnut-panelled wall frames a picture window onto Coldwater at night: the Glasshouse in cyan on the left, the Meridian's verdigris crown in the middle, the works and two quay cranes on the right, and the Basin in front with the pier and The Beacon. The host's desk, a wing chair, a side table and a tufted couch stand on a parquet deck; a swagged blue curtain and a brass star are the monologue mark; the band is on a riser to the left. Its pieces are in [gl/set-tonight.js](../client/game/js/panels/gl/set-tonight.js). Its marks stand on the deck with `lift: 0.3`, and a shot aims at a lifted mark's eyes (`subjectPoint` in sequence.js adds the lift).

The host walks on when the announcer says his name, does the greeting and the monologue standing on the star, and goes back to the desk after it. The announcement carries `blocking: { npc: host, to: 'walkon' }`: the 3-D picture cuts to a camera facing the star and he walks out from behind the curtain along the stand-up mark's `from` path, on a mark of his own that moves (`stepWalk` in sequence-player.js), so the shot follows him, with his own lower third in place of the announcer's. Tuning in late, or on a set with no `from`, he's just on the star. The talk show's first joke carries `blocking: 'standup'`. When the monologue's over, the band's `walkover` bit carries `blocking: { npc: host, to: 'seat' }`, and he walks from the star to the desk by the route on the desk mark's `via` (keyed by the mark he's leaving: along the front of the deck, up its step, between the guest chair and the side table and round behind the desk, the points' third number their height), so he introduces the guest from his seat. A show with no band sends him back on the first host line after the monologue instead. The house band (`@band` in the .bsm, [bsm-format.md](bsm-format.md)) also plays him on, buttons one joke and plays the guest on and the show off. The walker records it on the blackboard (`_block`), sends the studio floor its set again, and airs it to the 3-D views as a `blocking` overlay with the line; `stageFor` passes it on as each person's `to`, so a viewer tuning in mid-monologue sees him on the star. On the client, `liveBlock` in sequence-player.js moves the role to the set's mark with `standup` (the star, mark `e`), or back to the seat it was given, and redoes the shot of the line he's saying. A `standup` mark is never handed out as a seat. The Broadcast Studio's mark panel sets it.

A line under one word ("John", "AKERSON") is whoever's cast under that first name or surname. Before, `seat` matched full names only, so a short name took a free mark as a stranger with a rolled face and the wrong lower third.

The TV asks for the cast once a programme, and a request made between shows, before the graph names the new broadcast, gets none back, so every speaker was seated as a stranger with a rolled face under their own name. Now a line from somebody the stage wasn't given (`liveKnows`) makes the TV ask again (`onStranger` in tv-stage.js), once a name a programme.

## Studio Audience Door

A channel with a `studio_zone_id` is a room players can walk into, and while one of the
**acted** modes (`talkshow` / `gameshow` / `morning`) is airing, that room is a set with a
house in it. [plugins/broadcast/audience.js](../plugins/broadcast/audience.js) ticketizes it.

**The gate is a person, not a law.** It's a `registerMoveGate` (`broadcast:audience-door`)
that only bites when an NPC carrying `flags.audience_door` is standing on the tile *outside*
the studio, alive, and on shift (**08:00–02:00**). Dead, absent, or off-shift ⇒ no check at
all. That's the designed out, not a hole. It also only fires on the way in from outside
(`from.map_id !== to.map_id`), so moving between the studio's own interior rooms is free.

**A pass is a dated document.** The playlist has no day-of-week, so the date rides on the
ticket instead of the schedule. The box office stamps `player_inventory.custom_data.show_pass`
= `{ channel, broadcast, name, slot, date, time }`, where `slot` is the **absolute** airtime
index (in-game day × `SPORTS_GAMES_PER_DAY` + block) and is therefore self-dating. The doorman
admits you iff `show_pass.slot === sportsSlotIndex()`. Yesterday's pass is a souvenir, and he
says so. The pass is **not consumed** — step out and the same one walks you back in until the
showing ends.

**Off air there is no house.** With nothing acted airing, the doorman turns everyone away and
the box office sells for the **next** taping rather than the current one.

Selling is the engine seam `registerPurchaseStamp(itemId, fn)` in
[server/engine/vendor.js](../server/engine/vendor.js) — a per-purchase sibling of the static
`flags.prefill`. The stamper runs before credits move (so a refusal is free), returns a
`custom_data` bag or a string to refuse the sale with, and may carry a `_line` for the receipt.
A stamped unit **never** merges into an existing stack; `show_pass` is registered in
`INSTANCE_KEYS` + `NOT_INSTANCED_SQL` so pickUp/give/drop honour that too — two passes to two
different nights must never collapse into one row carrying the wrong date.

As built at KSAB-TV: **Orsino Tull** (`npc_ksab_doorman`) on the stage's facade `zone_district_912_911`,
**Dovie Deeb** (`npc_ksab_boxoffice`) selling `item_holo_ticket` at 25₵ from the same tile. Since the
Media Lot ([proposals/media-lot.md](proposals/media-lot.md)) the stage door opens onto the lot's
court, so the audience comes in through the gate on Foundry Way; the facade kept its id, so the
door works as it did.

`studio_live` also carries `news`: true while a station with a stage airs a `news` slot, off the
timetable alone. The lot's two vans go out with it, and `zone.describeRoom` says so in the car park.
The `headlines` message carries the day's headlines to the ticker on the Sentinel.

---

## AI Integration

### `BROADCAST_SAY` action

In an NPC's VINE behaviour graph:

```
Action node → type: BROADCAST_SAY
  channel_id: 'ch_ksab_tv'
  text: 'Good evening. Tonight's top story…'
```

The AI engine emits `npc.broadcast_say` → broadcast plugin queues the text on that channel. The NPC does not need to be in the studio zone for this path.

### `CHANNEL_HAS_VIEWERS` condition

```
Condition node → type: CHANNEL_HAS_VIEWERS
  channel_id: 'ch_ksab_tv'
```

Returns true if any player is currently watching that channel. Implemented via `broadcast-bridge.js` to avoid circular imports. The plugin also registers the **`IS_BROADCAST_SCHEDULED`** and **`AT_WORK_ZONE`** AI conditions (used by the studio-actor default graphs).

### The audience — NPCs reacting to what's on (as built)

Two separate things, deliberately, because they answer different questions.

**The beat that just aired** is the `tv-reactions` plugin ([README](../plugins/tv-reactions/README.md)).
`broadcastTick()` has always emitted `broadcast.message` for every beat it puts into every room
with a tuned device; nothing consumed it until now. The emit carries `programName`, `stationName`,
`mode` (the item's `playback_mode`) and `style` alongside the text, so a subscriber can tell a ball
game from a sermon without re-deriving the schedule — and would otherwise have to look the channel
back up, by which time the next beat could already have replaced it. The studio-floor emit is
flagged `onStage`, because in there the cast are *saying* the lines rather than watching them.

**The play that just happened** is the `sports-banter` plugin ([README](../plugins/sports-banter/README.md)).
A sports line that calls a moment carries `play` on the same emit: `{ sport, kind, for, against,
player, away, home, awayScore, homeScore }`, with `for` the club it was good for. `say` in
`assembleSportsGraph` takes it as `meta.play` and the tick copies it off the node; it never goes to
a client. Deadball tags `run`, `homerun`, `walkoff`, `doubleplay`, `tripleplay`, `error` and
`final`; Cluster Puck tags `goal`, `hattrick`, `fight`, `injury`, `death` and `final`. The room
reacts by who each NPC backs, and two fans of rival clubs are the likeliest to argue about it.
tv-reactions leaves any beat with a `play` alone.

**What's on generally** is a banter token. `getTopicContext()` in
[npc-banter.js](../server/engine/npc-banter.js) now resolves `{tv_program}`, `{tv_station}` and
`{tv_channel}` for the zone a scene is starting in, alongside the weather and sports tokens that
were already there. **They are unset in a room with no set on**, which is most rooms — so the
existing "a thread whose token has no value is skipped in favour of a plain one" rule means an
authored thread about the programme can only ever air in front of a screen. Nothing new was needed
to make that true.

The engine reaches this through the **`broadcast.getZoneNowPlaying`** action rather than an import,
since npc-banter is engine and must not reach into a plugin. The action returns the same shape as
the `getZoneNowPlaying()` export, which now also carries `mode` and `lastLine`.

`state.currentPlaybackMode` is the field behind `mode`. It is set wherever the tick selects a
playlist item (the daily-schedule path and the sequential loop), set to `'commercial'` on a
commercial break, and cleared everywhere `state.currentProgramName` is cleared. A news *channel*
has no playlist item at all, so it falls back to its `channel_type`; that is the one case where
the two agree by definition.

### `broadcast-bridge.js`

`server/engine/broadcast-bridge.js` breaks the circular import:

```js
registerViewerChecker(fn)    // called by broadcast plugin at startup
hasChannelViewers(channelId) // called by ai-behaviour evalCondition
// plus three more registered pairs, same pattern:
isNpcScheduledNow(npcId)     // drives the AT_WORK / HAVE_LIFE stage-occupancy rule
getNpcStudioZone(npcId)
isZoneWatched(zoneId)
```

**On air outranks the timetable.** `isNpcScheduledNow` is the *only* thing keeping an actor on set — `ai-behaviour.js` walks a studio NPC out of the building the first tick it reads false, before their own graph runs — so any moment the schedule says "off" is a cast member leaving mid-sentence, and the channel then tells viewers it has lost the studio floor. The answer therefore begins with the fact that outranks every window: **if the runner is currently putting a programme on air, everyone that programme anchors is working.** `tickBroadcastGraph` stamps the on-air cast (`_stampOnAirCast`, read off the graph's own `npc_anchor` nodes) on the channel state each tick, and the shift checker consults it first. The stamp expires after `ON_AIR_CAST_HOLD_MS` because the runner only ticks while somebody is watching — an unobserved channel has to let its cast go home rather than pinning them to the set. This subsumes the talk show's straddle grace (`talkshowCastTailMin`), which stays as the belt to this braces: every acted mode straddles its slot boundary the same way, and only the talk show had a fix.

### NPC Work Scheduling (`recalculateNpcSchedules`)

Broadcasts declare their on-screen hosts through `npc_anchor` nodes in their VINE graph — **except the assembled modes, whose stored graph is start-only and whose cast therefore comes from the pools instead**: `talkshow_pools` (host + sidekick + guest), `morning_pools` (host + cohost), `gameshow_pools` (host + sidekick) and `weather_pools` (**host**). A mode missing from that list is a structural, permanent no-show, and it is silent: `assembleWeatherGraph` still emits an `npc_anchor` and still stamps `_requireHost`, so the forecast was presence-gated on a caster who had no `work_zone_id`, no studio graph and no reason to ever walk in — and the self-heal pass at the bottom actively reverted any hand-patch. **Add the pool to the derivation in the same change that adds the mode.**

`recalculateNpcSchedules()` walks every scheduled broadcast, derives that set of NPCs, and:

- merges them into the playlist item's `conditions.npc_staff` (also surfaced at runtime as `runtime.playlist[].npcStaff`, populated in `loadChannelRuntimes`);
- overwrites each host NPC's `behaviour_graph` with `makeDefaultStudioGraph(studioZoneId)` and sets its `work_zone_id` to the channel's studio zone, so the NPC's `GO_TO_WORK` behaviour resolves to the studio and it shows up when its slot is on air.

It runs automatically **at plugin boot**, on **every** playlist save (`PUT /broadcast/channels/:id/playlist`), and on demand via `POST /broadcast/recalculate-schedules`. The `studio_zone_id` (channel) and `work_zone_id`/`studio_zone_id` (npc) columns are the wiring this depends on.

**Staffing is derived, so it is derived at boot.** `conditions.npc_staff` is the only thing that puts a cast member on the clock, and the content pipeline does not own that key — every playlist row in `content/` ships `conditions: []`. Without a boot pass, a database seeded from git had **no staffing at all**: nobody was ever on shift, nobody commuted, and every acted show sat on a stand-by card until a human clicked *Recalculate Schedules* in the dev panel. The boot call is converging (it writes only rows whose staffing changed), ends by reloading the channel runtimes, and is wrapped in a `try` — a plugin that can't staff its studios must still put pictures out. `scanChannelDay` now also reports `no_staff` / `staff_unreachable` / `staff_home_missing`, so an acted slot with no cast, or a cast member with no walkable route from `home_zone` to the studio, shows up in Channel Check instead of looking like a dead transmitter.

<a id="npc-hosts--studio-staffing"></a>
**Call time, not airtime.** A staff NPC comes on shift **before** their slot opens, because the walk
to the studio is real: the commute moves a few tiles per 15-second AI tick, and the KSAB cast sleep in
Solenne and Meridian apartments 15–25 tiles away. Reporting for duty at the instant the slot opened
guaranteed an empty couch and a **"has not yet arrived"** stand-by card over the top of every
programme — a structural no-show, not bad luck.

- **Daily slots** (`_staffCallSlot`): a staff NPC is also on shift during the run-up to their next
  slot. The lead is `STAFF_CALL_LEAD_REAL_MIN` **real** minutes converted to in-game seconds at read
  time (`_staffCallLeadGameSec`) — the walk is real while the schedule is in-game, so a fixed in-game
  lead would shrink as the clock sped up. The window wraps midnight, checks the day mask against the
  day the slot **opens** on (so a Friday-only show doesn't commute its cast on Thursday), and skips
  commercial breaks, which have no cast.
- **Talk shows** on a daily channel call the **guest** a whole slot early (`TALKSHOW_GUEST_CALL_LEAD`, three
  game hours), and the host and sidekick on the ordinary call time above, so they have their evening. A slot
  shorter than its three-hour block lets the cast go when it ends, once the tail has run. See [bsm-format.md](bsm-format.md#the-chair-gate).
- **The sleep wake-up is in the same currency.** `getNextShiftWakeMs` wakes a vendor one *game* hour
  before their counter shift, which is right for a shop's opening time and wrong for an air call: the
  call lead is booked in *real* minutes because the walk is real. At any brisk `timeScale` a flat 60
  game minutes is fewer real minutes than the lead itself, so a host woke up already late. The air
  branch converts its real lead at the live clock and takes whichever is longer — it can only ever
  wake somebody earlier, never later.
- **`GO_TO_STUDIO` is `GO_TO_WORK` with the studio preferred**, one case falling through to the other
  in `ai-behaviour.js`. It used to be a separate hand-rolled walker at a quarter of the pace, with no
  late-arrival catch-up and no blocked-commute warning — offered to authors in the VINE editor right
  next to the good one, with nothing to say which was which.

**Stage occupancy rule:** only actors whose slot is on air right now stay on the studio stage. `AT_WORK` holds a scheduled actor at the studio; the moment a slot ends (`isNpcScheduledNow` → false) the graph routes to `HAVE_LIFE`, which — for any actor still inside the studio building — walks them out to the exterior world tile (one zone per tick) before starting their random off-shift wander. So an unscheduled actor never lingers on the stage. This is enforced engine-side in `HAVE_LIFE` (`server/engine/ai-behaviour.js`), keyed off the actor's studio zone via the broadcast bridge; the studio building is identified as every interior zone sharing the studio zone's `map_id`, and the exit is the stage's `flags.world_exit_zone` (fallback `exits.out`).

---

## Furniture Contract

| Key | Where | Purpose |
|---|---|---|
| `tuned_channel` | furniture `flags` | Channel **number** this device is tuned to; what `loadZoneTunings()` joins on |
| `broadcast_receiver` | furniture `flags` | Item can be tuned to a channel |
| `broadcast_device_type` | furniture `flags` — `tv\|radio\|security_monitor\|portable_monitor\|camera` (default `tv`) | Controls `formatMessage()` output |
| `media_deck` | furniture `flags` | Item is a cassette deck (see Media Deck & Cassettes) |
| `tv` | item **tag** | `requiredTag` for the `use` specialized action that opens the TV panel |

Note the split: the USE action gates on the **tag** `tv`, while `doUseTv` then looks up the
`broadcast_receiver` **flag** — a set carrying the flag but no tag surfaces no examine action.

---

## Player Commands

| Command | Behaviour |
|---|---|
| `watch tv` / `tv` / `watch television` / `listen` | Opens the TV panel for the first `tv`-tagged device in the zone (`listen` is an alias of `watch`) |
| `tune <n>` | Tunes the `broadcast_receiver` device in the zone to channel `n`; re-sends `tv_panel` if panel is open |
| `tune 0` | Turns the device off; triggers CRT shutoff animation if panel is open |
| `tablettune <n>` | **Portable** — the Tablet TV app's dial. Needs no furniture; `0` powers the app's screen down. Never typed (the TV app's viewport sends it) |
| `use <deck name>` | Opens the media deck panel (`mediadeck_panel`) for the `media_deck`-tagged furniture in the zone |
| `load cassette` | Loads a carried `media_cassette` item into the deck in the zone; **consumes the item from inventory** (the tape physically goes into the deck) and sets it active. (`load` also has a chip/footage branch for surveillance datachips) |
| `eject` | Stops the deck's active cassette, **removes its broadcast from the deck's library**, and spawns the physical cassette item (`item_cassette_<showname>`) back into the player's inventory — at most one copy per broadcast can exist in the world at a time |
| `selectcassette <broadcastId>` | Switches the deck's active cassette among ones already in its library, without needing to carry the tape (used by panel row clicks) |

The plugin also owns the **media-deck piracy** verbs (`pirate`, `pirateresolve`, `air`) and the
**Emergency Broadcast System** verbs (`ebs`, `airemergency`, `endemergency`, below) — see the
broadcast row in [docs/plugins.md](plugins.md) for what each does.

---

## Media Deck & Cassettes

Implemented in `plugins/broadcast/index.js` (search `Media Deck`).

- A media deck is `furniture` with `flags.media_deck = true`, `flags.channel_id`, `flags.deck_cassettes` (array of `broadcast_id`s in its library), and `flags.deck_active` (the currently-loaded `broadcast_id`, or `null`).
- While a deck has `deck_active` set, its messages **override** the linked channel's own programming for any zone-tuned viewers (`_getDeckMessage()` takes priority over `getCurrentMessage()` in `broadcastTick()`). Ejecting clears `deck_active` and removes that broadcast from `deck_cassettes`, so the deck goes idle and the channel falls through to its own programming — if the channel has nothing else scheduled, `broadcastTick()`'s existing off-air logic kicks in and viewers see static / the channel's offline graphic, exactly as it would for any other no-content channel state. A deck-message lookup cache (`_deckCache`, 10s TTL) is explicitly invalidated on load/eject so this transition isn't delayed by the cache.
- Cassette items are `items` rows with a deterministic id `item_cassette_<showname>` (broadcast name, slugified) and `tags.media_cassette = true` / `tags.broadcast_id`. The same id convention is used both by the dev-panel BSM import flow (`POST /broadcast/cassette`) and by `eject`, so the two paths always converge on one item definition per broadcast rather than creating duplicates. Only one cassette can exist per broadcast — if a *different* broadcast's name slugifies to the same id, `_ensureCassetteItem` throws (`CASSETTE_NAME_COLLISION`) instead of overwriting; `POST /broadcast/cassette` returns `409` and `eject`'s fallback-create path returns an in-game error.
- The media deck panel (`client/game/js/panels/mediadeck.js`, markup in `client/game/index.html`) shows a cartridge "slot" that slides a cartridge graphic into view when a cassette is active, a scrollable library list (click a row to `selectcassette`), a read-only schedule preview, and a LOAD / EJECT button row (LOAD sends `load cassette`, EJECT sends `eject`).


### Small-format players (`flags.mini_deck`) — the betamax

A **tape player** is a media deck scoped to one room and one set: a squat top-loading box
that sits on a television and plays whatever is in it, on a loop, until somebody stops it.
First example: `furn_betamax_zone_grindhouse_interior` in the Grind House.

It is **the same `object_type: 'media_deck'`**, and that is the whole design. Reusing the deck
gets `load` / `eject` / `selectcassette`, the examine panel with its LIVE/LOAD dots, and the
zone-scoped channel override for nothing — and `_playDeckItem` **already loops a flat list on
its own duration**, so "plays until stopped" required no playback code at all. `mini_deck` is
a marker for the physical thing (one tape, one receiver), not a second mechanism.

**How the television "tunes to" it: it doesn't.** `_zoneDeck(zoneId, channelId)` finds decks in
the *same zone* and prefers the one whose `flags.channel_id` matches the channel the viewer's
set is on. The set stays on its channel; the deck **substitutes what that channel shows, for
that room only**. So the linkage between player and TV is simply that both furniture rows carry
the same `channel_id` — there is no pairing table and no cable.

**Channel 0 is the VCR input** (`ch_0_vcr`, name `VCR`), exactly as every television that ever
had a tape deck under it. Tape players carry `channel_id: 'ch_0_vcr'`; **KSAB-TV on 7 is
independent**, so putting a tape on no longer hijacks the station in that room — you change
input, the way you would in life.

#### Absorbed into the set — the `tv_deck` strip

*Built.* A `mini_deck` standing under a television is **one appliance in the room's eye**, so it
is no longer a thing in the room pane at all: `attachChildren`
(`server/engine/commands/describe.js`) claims it and prints nothing, and the television's own
display carries a **reduced transport** instead — `tv_deck`, pushed by `pushTvDeck()` and drawn
by the 📼 drawer in `client/game/js/panels/tv.js`. What's loaded, the shelf, what you're
carrying, EJECT, one button that puts the set on the deck's own channel — the classic VCR
confusion, and the thing the strip most exists to fix — and, for a player who has SPECTER, the
spare input. That last one is **one verb both ways**: bare `patch` pulls the jack when a feed is
already in and otherwise answers with the player's own cameras as clickable prose, so the strip
never has to know whether they own one.

Three rules hold it up:

- **Reduced, never a second implementation.** The full chassis — schedule preview, the SPECTER
  cam input, the pirate console — stays behind `use <deck>`. The strip **decides nothing**:
  every control sends a verb string a player could have typed (`selectcassette <id> tv`,
  `load cassette <name>`, `eject`, `tune <n>`) and redraws from the server's answer. The lone
  `tv` suffix on `selectcassette` says *which surface asked*, so the answer refreshes the strip
  instead of throwing the deck chassis up over the television you're watching.
- **Absorb only where mis-attribution is impossible** — exactly one consumer deck and exactly
  one receiver in the zone, or a pinned `flags.attached_to`. `_absorbedDeckFor()` and
  `attachChildren` apply the same test, so the two surfaces can never disagree about which set
  a deck is under. Anything ambiguous keeps its old satellite row and gets no strip.
- **A STATION deck is never absorbed**, and neither is anything at the **log** Display Mode
  rung, where no TV panel opens. Seeing a transmitter deck is the entire discovery path for
  `pirate`, and absorbing a deck behind a surface that doesn't exist would strand it. Both fall
  back to the `↳` satellite row, which is what regress pins.

That required freeing `0`, which used to mean *off*. **Powering down is the power button, not a
dial position**: in `client/game/js/panels/tv.js` a **tap** closes the view and leaves the set on,
a **450 ms hold** sends `tv_poweroff` and switches it off room-wide. `_applyTuning` now takes an
explicit **`TV_OFF`** sentinel, and both `tune` and `tablettune` accept the word `off`. The two
dials are deliberately identical — a tablet standing in a room with a deck in it watches the tape
on 0 like anything else.

**Small-format cassettes** carry `tags.beta_cassette` alongside the usual `media_cassette` +
`broadcast_id`. A full-size deck reads them perfectly well; the tag exists so the little players
can refuse the big deck cassettes, which physically would not fit. It has no playback behaviour.

### The spare input: a SPECTER camera instead of a tape (`flags.deck_cam_source`)

A consumer deck has one input, and with SPECTER on your tablet it can be one of **your own
sticky cams** rather than a cassette. Patch a feed in and the set in that room shows the camera,
live, refreshed every 5 s. `patch <cam>` / `patch off`, or the **Patch →** action on a focused cam
in the tablet's SPECTER app, or the `IN` row at the top of the deck panel's library list.

- The flag is `flags.deck_cam_source = { deviceId, label, zoneId }`, and the input is
  **exclusive**: `_getDeckMessage` checks it *before* the cassette path, and loading or selecting a
  tape clears it (the tape stays in `deck_cassettes`, so pulling the jack resumes where it was).
  `_miniDeckPlayback` counts a patched cam as loaded, so the panel and the examine readout say
  `▶ PLAYING: LIVE FEED — <zone>` rather than "nothing loaded" — the set still has to be on the
  deck's channel, same rule as a tape.
- **Deliberately `mini_deck` only.** A domestic deck transmits nothing, so this puts the feed on
  *your* wall and nowhere else. Putting a spy cam on a city channel stays the piracy route
  (`pirate` → `air live`), which is a crime and should keep costing what it costs. A station deck
  refuses `patch` and says so.
- **Jam, spoof, battery and damage are not re-decided here.** The frame comes from surveillance's
  `camPatchFrame(deviceId, ownerId)`, the one sanctioned way for another plugin to turn a device id
  into a frame; a spoofed cam plays its clean empty-room lie on your TV exactly as it does in the
  hub, and a jammed one reads `▓ JAMMED`. Both that helper and `camSourcesFor(ownerId)` run off
  surveillance's 4 s device cache, and the deck memoizes the resolved frame for 4 s
  (`_camPatchCache`), so **a patched deck adds no query per tick**.
- A cam that dies for good (24 h burnout, smashed, retrieved) makes the next frame drop the patch
  itself — lazy cleanup, so nothing has to know to come and tidy up after a device.
- The cross-plugin seam is two exports on broadcast: `miniDeckHere(zoneId)` (is there a deck to
  take a feed — cache read, no query) and `patchCamToDeck(player, deviceId)` (patch/unpatch by id).
  Every gate lives in broadcast; the SPECTER app only asks.

**One fix this needed:** `canOperateDeck` now returns true for any `mini_deck`. A consumer deck is
an appliance, not a transmitter — there is no frequency to seize — and until this, a resident
could not put a tape in the machine in their own flat.

### The proprietor puts their tape back on

A deck may name `flags.deck_owner_npc` and `flags.deck_default`. Anyone can stop it or tune the
set to a real station — and while that NPC is in the room, they will put it back on the next
`tick.minute`, with a line about it. Two flags, no bespoke code per shop.

Scoped to zones that currently contain a **player**: a tape reverting in an empty room is both
unobservable and a pointless write, and sweeping ~5,800 zones a minute to find out would cost
more than the feature is worth. (This is the broadcast plugin's only engine hook.)

### A set fed from another room (`flags.deck_feed`)

*Built 2026-10-18.* A deck answers for sets in its own room, so a screen in one room and its tape
player in another showed nothing: Midway Parks's tape player is in the projection box and its
screen is in the auditorium. A receiver can name the deck that feeds it, as a furniture id in
`flags.deck_feed`. The viewer's-room lookup (`_zoneDeck` with `strict`) follows it when the room has
no deck of its own on that channel; nothing else does, so loading or ejecting still needs you at the
deck. A fed room's cached resolution catches up on the 10-second TTL.

### A deck's programme (`flags.deck_programme`)

*Built 2026-10-18.* A deck can keep a programme, shaped like a vendor's hours, in game hours:

```json
"deck_programme": { "fri": [{ "from": 22, "to": 24, "tape": "bc_sister_steel" }], "sat": [{ "from": 22, "to": 24, "tape": "bc_sister_steel" }] }
```

- Inside a showing its tape should be up; outside every showing, `deck_default` should.
- The deck changes tape once, at the edge of a showing, and records the showing in
  `flags.deck_programme_key`. Between edges a player can put on anything and it stays.
- A showing whose tape isn't in the deck's library doesn't run: a player took it, and putting it
  back would make a second copy.
- It runs from the playback path, so only while somebody is watching. The proprietor's revert
  (above) wants the programme's tape too (`_deckWants`).
- Midway Parks's deck runs the Grind House's Sister Steel as the late show on Friday and Saturday,
  and The Meter Reader the rest of the time.


---

## The Emergency Broadcast System

*Built.* `plugins/broadcast/index.js` (search `Emergency Broadcast System`), client console in
`client/game/js/panels/ebconsole.js`. The Echelon's Emergency Broadcast Console
(`furn_echelon_emergency_deck`, in `zone_echelon_broadcast`) is the only machine in Architect
that can seize every tuned television at once.

It is a media deck by flag (`media_deck`) and nothing like one in use: no channel, no schedule,
no transport. `use <console>` routes it to its own surface, and the whole surface is `ebs`
sub-verbs.

| Command | Behaviour |
|---|---|
| `ebs` / `ebs status` | Opens the console (or prints its readout at the Display Mode `log` rung) |
| `ebs on` | Throws the switch. Every tuned set in the city carries the console's source |
| `ebs off` | Releases the airwaves; normal programming resumes |
| `ebs source cassette` \| `ebs source live` | Which source goes to air |
| `ebs cam <n\|name>` | Cuts the live feed to one of the studio's cameras |
| `ebs tape <n\|name>` | Loads one of the console's bulletins |
| `ebs ticker <text\|off>` | The crawl along the bottom of every screen in the city |
| `airemergency [id]` / `endemergency` | The older way in. Same switch, same rules |

Admin/dev only, on every sub-verb but `close`.

### The four rules

**The switch is the only RAM-only part.** What the console is set up to DO — source, camera,
ticker — is configuration and lives on the deck's own furniture flags (`eb_mode`, `eb_cam`,
`eb_ticker`), exactly where the pirate console keeps `pirate_crawl`. Whether the switch is
currently THROWN is not: a city-wide hijack that survives a restart is a thing nobody in the
room did, so a reboot releases the air and remembers the bulletin.

**The system is its own transmitter, and the test lives in one function.** A seized channel is
not putting out its own programme, so asking whether its gallery still has power is asking about
a station that is no longer transmitting. ⚠ Before this, `channelTransmitterLive` sent a dark
channel off_air BEFORE the override was ever consulted, and the hijack missed exactly the screens
a hijack is for. `if (emergencyOverride) return true` is the first line of that function rather
than a test at each of its three call sites, because a fourth call site is one more chance for
two expressions to disagree.

**LIVE puts the ROOM on air, not a picture of it.** A camera in a room with people in it should
carry what those people do, which is the same audience seam the studio relay already is, pointed
at every set in the city instead of one channel's. So somebody stands in front of the camera and
speaks, and the city hears it. ⚠ What a camera can see is decided once, in `_relayableAir`, shared
by both relays — never re-air the show's own performance, foot traffic is not television, and a
room event is HTML that has to shed its transport on the way to a screen that escapes. ⚠ And the
studio relay **stands down entirely** while the air is seized: no channel is carrying its own
content, and if the emergency camera happened to be a channel's studio both relays would serve
the same line to the same viewer.

**An edit made while the switch is thrown has to reach the air.** The override snapshots its
source when it is engaged, so writing the flag alone would leave the console reporting LIVE while
the city went on watching the tape. `ebs source` and `ebs tape` re-engage through the one engage
path, so a source that cannot go to air (live, no camera) refuses there in the same words it
refuses anywhere else. ⚠ `ebs cam` deliberately does NOT re-engage — re-engaging restarts the
bulletin, and a vision mix during a live address should not interrupt the address.

### ⚠ A beat that repeats its key takes the channel off air

The tick runs at 1s and every beat the system emits lasts longer than that: a bulletin line holds
for its six-second `message_interval`, a ticker or a camera cut for its five-second slot.
`broadcastTick` treats `result.key === state.lastMsgKey` **exactly as it treats no content at all**
— `wasActive` goes false and the off-air static card is pushed to every viewer. So a beat emitted
on all of its ticks showed content for one second and static for the rest. Measured before the fix:
**5 content lines and 5 off-air cards over 20 seconds.**

`_emergencyMessage` speaks only when the beat actually CHANGES, and answers `live_relay` on every
other tick — the style the tick already understands as "the channel is up and carrying nothing of
its own", and which the tablet tuner, the deck preview and catch-up all already skip. ⚠ The last
beat is remembered **per channel** (`state._ebKey` on the runtime object), never on the override:
the override is one object shared by every channel in the city, and a marker on it would hand the
beat to whichever channel the tick reached first. ⚠ And it cannot read `state.lastMsgKey`, because
the tick overwrites that with the hold's own key on the very next line.

⚠ **The pirate console's `live` mode and its crawl have the same shape and are NOT fixed** — both
key on a five-second slot (`pirlive:`, `pircrawl:`), so a seized station flickers the same way.

### The ticker

`style: 'ticker'` beats, which the TV panel already renders into the marquee strip along the
bottom of the set (`_startTickerAnimation` in `client/game/js/panels/tv.js`). The crawl rides
**one five-second slot in three**, the cadence the pirate crawl uses, so it re-scrolls alongside
the content instead of replacing it. Clamped to `EB_TICKER_MAX` (200 chars) rather than rejected.

### The studio

Two cameras (`cam_echelon_eb_1`, `cam_echelon_eb_2`) and a gallery monitor
(`furn_echelon_eb_monitor`, an ordinary `broadcast_receiver` tuned to 7). The monitor needs no
special case: while the system is off it carries channel 7 like any other set, and while it is on
it carries the hijack like any other set, which is the point of the hijack being a channel-level
override rather than a delivery of its own.

A camera can be NAMED by content — `media_cameras.flags.camera_label`, read by the roster in
`loadChannelRuntimes`, the same field a camera droid already uses. Without it the only name a
bolted-down unit can have is one derived from its id (`_cameraLabel` pulls the crew number out of
`cam_<channel>_3_<ts>`), so "Camera 2" has to be smuggled into the primary key.


## Game Client — Passive vs Active

The **server** (`broadcastTick`) decides who gets what: it splits the players in a tuned
zone into active watchers (TV panel open on that channel) and everyone else, and sends
each group a different message type. There is no client-side counter.

### Passive viewers (not watching)

Any player in a zone tuned to a channel who does **not** have the TV panel open overhears
spoken content as ambient background TV. When a message carries a `speech` component, the
server sends that player a `broadcast_ambient` with the actual `speechText`; the client
renders it as:

```
[TV] "…the spoken line…"
```

This fires at most once per new broadcast message (the `lastMsgKey` guard) **and** at most once
per 30 seconds per zone+channel (`AMBIENT_LINE_EVERY_MS = 30000`), and only for messages that have speech — non-spoken
content (graphics, music, tickers) never leaks into the main chat stream. It does **not**
depend on anyone else in the room actively watching.

### Active viewers (TV panel open)

All broadcast messages for the active channel are routed to the TV panel. `style: 'ticker'`
goes to the ticker strip. `style: 'svg'` is injected as live SVG markup. All others append
as text. Beyond these two, the server↔client wire also carries **`tv_overlay`** (score bug /
standings / overlay nodes), **`deck_overlay`** and **`deck_broadcast`** (media-deck preview),
**`audio_music`** (music nodes), and **`tv_off`** (`tune 0`). The `broadcast` handler also applies
`programName` to the panel header. Simplified, `dispatch.js`'s two core handlers:

```js
broadcast: (msg) => {
  const views = tvViewsForChannel(msg.channel);   // every surface tuned to this channel
  if (!views.length) return;
  if (msg.style === 'off_air') {
    for (const v of views) v.showOffAir(msg.offlineGraphicContent || null, msg.offlineGraphicType || 'ascii');
    return;
  }
  for (const v of views) {
    v.showOnAir();
    if (msg.style === 'ticker') v.updateTicker(msg.message);
    else { v.appendMessage(msg.message, msg.style, msg.duration, msg.hasGameday); v.speak(msg.message, msg.style, msg.duration); }
    if (msg.programName !== undefined) v.setProgramName(msg.programName);
  }
},
broadcast_ambient: (msg) => {
  if (msg.speechText) appendMsg(`[TV] "${msg.speechText}"`, 'broadcast-ambient');
},
```

---

## Two TV surfaces, one renderer

Television is presented on **two** surfaces, both driven by the same code:

| Surface | Opened by | Reception |
|---|---|---|
| Standalone CRT popup (`#tv-panel` in `index.html`) | `watch tv` / `tv` / `use <television>` at a physical set | Zone-tuned — needs a `broadcast_receiver` device in the room |
| **Tablet TV app** (Tablet OS → 📺 TV) | Tapping the app tile | **Portable** — streams anywhere, no device required |

`client/game/js/panels/tv.js` is a **factory**, not a singleton: `createTvView(root, opts)` binds an
instance to any container carrying the `data-tv="…"` hooks (`window`, `content`, `messages`, `static`,
`knob`, `scorebug`, `gameday`, …). The standalone markup in `index.html` keeps its `id`s purely so
`styles.css` still matches; the renderer itself only ever looks up `data-tv`. The historical exports
(`openTvPanel`, `appendTvMessage`, …) remain as thin delegates to a default instance bound to
`#tv-panel`, so `dispatch.js` and `initTvPanel()` are unchanged.

Because both surfaces can be open on **different channels at once**, `dispatch.js` no longer routes to
one global panel — it fans each `broadcast` / `tv_overlay` message out via `tvViewsForChannel(channelId)`.
`tv_panel` routes on `msg.dest`: `'tablet'` feeds the app's viewport, anything else pops the CRT set.

Two instance-level details keep the surfaces from fighting over global audio: each gets **its own
hum/static loop ids** (suffixed with the instance key), and a single module-level `_speechOwner`
means only the most recently tuned surface narrates.

### Portable reception (`tabletTuners`)

`broadcastTick` iterates `zoneTunings`, so it can only ever serve players standing in a tuned zone —
the tablet needed its own path:

- **`tabletTuners: Map<playerId, channelId>`** — deliberately separate from `tvWatchers`, which is
  what lets a player watch the wall set on CH 7 and the tablet on CH 3 simultaneously. Registered via
  the raw `tablet_tv_watch` / `tablet_tv_unwatch` messages (bridged in `server/index.js` to the
  `tablet_tv.watch`/`.unwatch` events) and by `tablettune`; cleared on logout.
- **A final pass in `broadcastTick`** (`_tabletBroadcastPass`) delivers to those tuners. The critical
  invariant: the VINE graph walker is stateful and must advance **exactly once per channel per tick**,
  so every pass records what it resolved into a per-tick `tickResults` map, and the tablet pass
  **reuses** that beat rather than re-resolving. It only resolves fresh for a channel nothing else
  drove (and then claims it in `activeChannels`). Getting this wrong makes viewers skip lines.
- **One player, two surfaces, one copy of each beat.** `tvWatchers` and `tabletTuners` are separate
  registrations on purpose, but `dispatch.js` fans a `broadcast` message out to *every* view on that
  channel — so if both passes send the same beat to the same player, each screen renders it twice,
  plays the music twice, and stacks the overlays. `broadcastTick` records `"<playerId>:<channelId>"`
  in a per-tick `servedThisTick` set as the zone pass delivers, and `_tabletBroadcastPass` skips
  anyone already in it. The studio-floor relay does the same with its own `sentTv` set.
- Off-air, score-bug/gameday/standings/sports-FX overlays, `audio_music`/`audio_sample` and the
  per-line `duration` all reach tablet tuners identically. There's no `broadcast_ambient` — a tablet
  has no room to leak into. Formatting is always `tv` (no `[Radio]`/`[FEED]` prefix).
- The whole pass is guarded by `if (tabletTuners.size)`, so it costs nothing when nobody has the app
  open (and never wakes an idle server).

## TV Panel (`client/game/js/panels/tv.js`)

### Structure

```
╔═══════════════════════════════════════════════════════╗
║  STATION NAME          CH 7    Program Name  ● LIVE   ║
╠═══════════════════════════════════════════════════════╣
║                                                       ║
║            Scrollable broadcast content               ║
║                 (history up to 200 msgs)              ║
║                                                       ║
╠═══════════════════════════════════════════════════════╣
║  BREAKING • ticker text scrolls here right-to-left •  ║
╠═══════════════════════════════════════════════════════╣
║      [ − ]  (knob)  [ + ]        5.00                 ║
╚═══════════════════════════════════════════════════════╝
```

### Message rendering (`appendTvMessage(text, style, duration, hasGameday)`)

| Style | Render method |
|---|---|
| `raw` | `div.textContent = text` |
| `ticker` | Routed to the ticker strip, not the content area |
| `ascii_art` | `pre.textContent = text` — monospace, pre-wrapped, coloured by `--tv-header-color` |
| `svg` | `div.innerHTML = text` — SVG injected as live markup, `max-width:100%; height:auto` |
| `credits` | Scrolling credits crawl (with header detection) |

`svg`, `ascii_art`, and `credits` are treated as **title cards** — they clear the screen before
rendering. The optional `duration` arg is threaded from the server message.

SVG graphics are centred and scale to fit the panel width. Because graphics are dev-authored (not player input), innerHTML injection is safe.

### Themes

Each channel can reference a `theme_id` from `media_themes`. `applyTvTheme(theme)` sets CSS variables on `#tv-window`:

| Variable | Controls |
|---|---|
| `--tv-bg` | Panel background |
| `--tv-border` | Border and glow colour |
| `--tv-text` | Content text colour |
| `--tv-header-color` | Header accent, knob line, ticker label |
| `--tv-live-color` | LIVE badge pulse colour |
| `--tv-ticker-color` | Ticker text colour |

Built-in theme presets (applied via `data-theme` attribute): `corporate`, `crt`, `emergency`, `security`, `pirate`.

### Frequency Tuner

- **`[data-tv="freq-display"]`** (`#tv-freq-display`): current dial position to two decimals (e.g. `7.00`).
- **`[data-tv="tune-down"]` / `[data-tv="tune-up"]`**: step to the previous/next channel in `_tvChannelList`, wrapping. The two chassis step differently **on purpose** — the CRT is analogue and *sweeps* (`_sweepDialTo`, `DIAL_SWEEP_SPEED`) through the static in between so the buttons read like a slow hand-turn; the tablet is digital and snaps straight to the channel.
- **Knob click**: cycles to the next channel in `_tvChannelList`, wrapping around. The knob's rotation tracks the dial (`_tvFrequency / TV_DIAL_MAX × 360°`).
- Every dial position change routes through `tunerInput(val)`, which cross-fades static against content by distance from the nearest channel. Lock range `LOCK_RANGE = 0.25`: within this many channel-numbers of a real channel, the tuner locks and calls `_tvTuneTo(n)`.

### Off-Air State

When a channel goes silent the server sends:

```js
{
  type: 'broadcast', channel, style: 'off_air',
  offlineGraphicContent: '...' | null,
  offlineGraphicType: 'ascii' | 'svg'
}
```

`showTvOffAir(content, type)`:
- If `content` is set: calls `appendTvMessage(content, type === 'svg' ? 'svg' : 'ascii_art')`.
- Otherwise: hides content, shows `#tv-static` with CSS flicker loop.

The off-air signal fires immediately in `buildTvPanel()` when a player opens or re-tunes to a currently-silent channel.

### Tune-In Animation

1. Content hidden; static overlay shown at full opacity.
2. Knob SVG rotates 360° over ~1.1 s (`tv-knob-spinning`).
3. After 1.1 s: static fades out; content reveals.

### CRT Shutoff Animation (`shutdownTvPanel()`)

Triggered by: close button, ESC, backdrop click, or server `tv_off` (from `tune 0`).

```
0%:   full size, normal brightness
10%:  scaleY(0.012) — snap to thin horizontal line, 4× brightness flash
28%:  line contracts horizontally, brightness drops
100%: scaleY(0.012) scaleX(0), brightness(0) — vanishes
```

Duration: 0.55 s. `closeTvPanel()` (programmatic, instant) bypasses the animation.

---

## Dev Panel

All broadcast tools live under a single **📺 Broadcasts** nav item. The panel renders a tab bar with five sub-tabs. Opening the Broadcasts panel fetches all required data in parallel: broadcasts, channels, NPCs, themes, graphics, zones.

### Sub-tabs

| Tab | File | Purpose |
|---|---|---|
| 📺 Broadcasts | `broadcast.js` | Storyboard canvas editor for individual broadcast assets |
| 📡 Channels | `broadcast-channel.js` | Channel metadata, playlists, camera manager |
| 📅 Schedule | `broadcast-schedule.js` | 24-hour timeline drag-and-drop scheduler |
| 🎨 Themes | `broadcast-themes.js` | CSS variable theme editor for the TV panel |
| 🖼 Graphics | `broadcast-graphics.js` | ASCII art and SVG graphic asset library |

Navigating between tabs preserves the loaded data (`_bcSuiteData`). Mutations (save/delete) in any sub-tab call `bcSuiteRefresh(tabName)` to re-fetch all data and re-render the suite on the correct tab.

### Broadcasts Tab (`broadcast.js`)

Split-pane: sidebar list + storyboard canvas editor.

**Sidebar**: all broadcasts with category colour dot and channel badge. "+ New" creates a blank broadcast. "↑ BSM" runs the BSM import flow.

**Canvas editor card types** and their inline field editors:

| Card type | Fields |
|---|---|
| `say` | Text (textarea), Style (raw / emote / narrate / system) |
| `ticker` | Ticker text (textarea) |
| `wait` | Duration (seconds) |
| `npc_anchor` | NPC ID (text) |
| `camera_cut` | Zone (dropdown from all zones), Label |
| `overlay` | Graphic (dropdown from `media_graphics`), Overlay text |
| `title_card` | Graphic (dropdown from `media_graphics`) |

`camera_cut`, `overlay`, and `title_card` card fields use populated dropdowns (zones and graphics are pre-fetched with the suite data) rather than plain text ID inputs.

**⬡ VINE button**: opens the full VINE graph modal. On save, the canvas syncs via `_bcBuildCards()`.

### BSM Import Flow

The BSM (Broadcast Script Markup) importer runs a three-step modal flow:

**Step 1 — Channel selection** (`_bcShowImportChannelModal`):  
Before any dependency checks, the user assigns the broadcast to a channel. Options:
- Pick an existing channel from a dropdown.
- Select "no channel" (imports unassigned).
- Select "+ Create new channel…" — expands an inline form with name, number, and a **Pick zone on map** button. Clicking the map button opens the same world-grid zone picker used in the dependency resolver. The chosen cell creates a new zone (`zone_ch_<n>_<ts>`) with the label `<channel name> Studio`, which becomes the new channel's `zone_id`. The channel is created with `channel_type: 'playlist'` before proceeding.

**Step 2 — Dependency resolver** (`_bcImportDependencies`):  
Checks the script's referenced NPCs and broadcast room zone IDs against the DB. Missing entities are listed in a modal with Create / Place on Map actions per item. The Finish Import button enables only when all dependencies are resolved.

**Step 3 — Import save** (`_bcImportSave`):  
Uploads any graphic assets embedded in the BSM file, then creates or overwrites the broadcast. The channel selected in Step 1 takes precedence over any `@channel` directive in the BSM file.

### Channels Tab (`broadcast-channel.js`)

Per-channel settings: name, number, type, station name, theme, idle broadcast, news categories, loop toggle, enabled toggle.

- **Studio Zone**: dropdown of all zones (the zone where NPC hosts work).
- **Offline Graphic**: dropdown of all `media_graphics` entries (the graphic shown when the channel is off-air).

The channel editor also fetches graphics and zones fresh on open, so newly created zones appear immediately.

Below the channel list, the **Cameras** section manages `media_cameras` entries. The camera editor's Zone dropdown is fetched fresh on open.

### Schedule Tab (`broadcast-schedule.js`)

Sidebar channel list (left) + per-channel 24 h timeline (right). Broadcast assets live in a library drawer below the timeline and can be dragged onto the timeline to create playlist slots. Slots are resizable (right edge drag) and repositionable (body drag), snapping to 30-second intervals.

### Graphics Tab (`broadcast-graphics.js`)

The graphic editor modal opens with three tabs:

**🎨 ASCII Canvas** — cell-grid painter. Click to paint characters from the palette, use arrow keys to move the cursor, type any character to paint it. Supports resize. Syncs bidirectionally with the Text tab.

**✏ Text** — raw textarea. Paste ASCII art or hand-write SVG. Live preview below. Syncs to canvas on tab switch. If the content starts with `<svg`, saving auto-sets `type: 'svg'`.

**◈ Vector** — live SVG canvas editor (modal widens to 960 px):

- **Tools**: Select (↖), Rect (▬), Circle (●), Line (╱), Text (T)
- **Creating**: drag on the canvas to draw rects, circles, lines; click to place text (prompts for content)
- **Selecting**: click a shape with the Select tool; drag to move; 8 resize handles on rects/circles; 2 endpoint handles on lines
- **Properties panel** (right sidebar): fill + stroke colour pickers with hex fallback, stroke width, opacity; type-specific fields (text content, font size/weight/family; rect corner radius)
- **Shape list**: shows all shapes top-to-bottom, click to select, ↑↓ to reorder z-order, ✕ to delete
- **Canvas controls**: width, height (default 640×360), background colour
- **Saving**: serialises shapes to a clean `<svg xmlns=…>` string, sets `type: 'svg'` automatically
- **Loading**: parses editor-generated SVG back into the shape list when reopening. Hand-edited SVG can be loaded via the Text tab and then switched to Vector for further editing.

### API Routes

All broadcast routes use `directAPI`:

| Method | Path | Action |
|---|---|---|
| GET | `/broadcast/broadcasts` | List all broadcasts |
| POST | `/broadcast/broadcasts` | Create broadcast |
| PUT | `/broadcast/broadcasts/:id` | Update broadcast |
| DELETE | `/broadcast/broadcasts/:id` | Delete broadcast |
| GET | `/broadcast/channels` | List channels with playlist |
| POST | `/broadcast/channels` | Create channel |
| PUT | `/broadcast/channels/:id` | Update channel |
| PUT | `/broadcast/channels/:id/playlist` | Replace entire playlist (re-runs NPC work-scheduling — see below) |
| GET/DELETE | `/broadcast/channels/:id/ejected-slots` | List / clear a channel's ejected-cassette slots |
| POST | `/broadcast/channels/:id/restart` | Restart a channel's runtime |
| GET | `/broadcast/channels/:id/debug` | Static day-scan broadcast debugger (`scanChannelDay`) |
| POST | `/broadcast/ensure-studio` | Attach/backfill a channel's studio interior rooms; places by `studio_zone_id` or `grid_x`+`grid_y` with neighbor auto-wiring |
| POST | `/broadcast/create-studio` | Create a new studio zone for a channel |
| POST | `/broadcast/recalculate-schedules` | Force `recalculateNpcSchedules` across channels |
| GET | `/broadcast/cameras` | List cameras |
| POST | `/broadcast/cameras` | Create camera |
| PUT | `/broadcast/cameras/:id` | Update camera |
| DELETE | `/broadcast/cameras/:id` | Delete camera |
| POST | `/broadcast/cameras/:id/clear-buffer` | Wipe a camera's recording buffer |
| POST | `/broadcast/cameras/:id/to-broadcast` | Convert a camera buffer into a broadcast asset |
| GET | `/broadcast/graphics` | List graphics |
| POST | `/broadcast/graphics` | Create graphic |
| PUT | `/broadcast/graphics/:id` | Update graphic |
| DELETE | `/broadcast/graphics/:id` | Delete graphic |
| GET | `/broadcast/themes` | List themes |
| POST | `/broadcast/themes` | Create theme |
| PUT | `/broadcast/themes/:id` | Update theme |
| DELETE | `/broadcast/themes/:id` | Delete theme |
| POST | `/broadcast/cleanup-orphans` | Remove orphaned broadcast rows |
| POST | `/broadcast/studio-info` | Studio zone info helper |
| GET/POST | `/broadcast/deck` | Media-deck state / mutations |
| POST | `/broadcast/cassette` | BSM-import cassette item creation (see Media Deck & Cassettes) |

---

## Operational Notes

- **Tick cadence**: 1 second (`BROADCAST_TICK_MS`), on the scheduler's `1s` tick. The tick is how often the walker looks, not the pace of the show. A hold runs from when its beat was *due*, so what a tick is late by comes off the next hold and nothing adds up over a show.
- **One programme a channel a tick, for every room** (`_airTick`, then `_airToRoom`). The walker is stateful, so what's on is worked out once and handed to each room tuned to the channel. Until 2026-12-27 it was worked out again for each room, and rooms on one channel split its lines between them: with three rooms tuned, one bar went 139 s without a line. Never call `_resolveTickMessage` inside the room loop.
- **A deck with a tape in it is its own programme** (`_tapeRuntime`). A VCR is channel 0 in every room that has one, so each deck gets a runtime of its own that reads through to the channel's for anything it hasn't set. `_runtimeFor(playerId, channelId)` is what a player's set is showing; the catch-up and the 3-D stage ask it. While a tape holds a line the channel's programme isn't asked for, or each would reset the other's blackboard to its title card.
- **A beat that takes no airtime goes out with the beat it leads into** (`free` on the walker's result, `before` on the one that's sent): a script's CAM, MARK, MOOD and SCENE lines, the letterbox, taking an overlay down. Each used to cost a whole tick of silence.
- **Other beats**: a crowd reaction 2 s, a hush or a fade out 1.5 s, a cue neither picture draws (a break, a dissolve, coming back) half a second, an act its reading (1.5 s at least), a lower third 2 s of airtime and a ticker 1.5 s, since the show goes on under both. A card, music and an act card hold what they're given. A `wait`'s length is `seconds` or, from the script compiler, `duration`; until 2026-12-27 only `seconds` was read and every `WAIT` in a script ran for five.
- **Narration when every set is in 3-D.** The 3-D picture performs a line nobody says, and neither reads it out nor captions it, so a 30 s reading was 30 s of a still room. The set tells the server when its 3-D picture goes up and comes down (`tv_stage` with `live`), and while everybody watching a channel has it up those lines hold 2.4 s at most (`STAGED_AIR_MS`). One set on the text picture and they're held for a reading. A show watched that way ends ahead of the clock, and `_overEarly` gives what's left to the adverts when it's too short for another pass.
- **Stretches with nobody speaking, when every set is in 3-D** (`_quietMs`, `bb.shotHeld`, `bb.waited` in the walker). A line that names nobody on the set gives the 3-D picture nothing to do but hold its shot, so a run of them holds one shot once and the rest don't air. A line that starts with the name of somebody in the cast is acted, so it always airs. A run has one of the script's pauses, 3 s at most. An untimed title card is up for 5 s, an act card 4 s, music holds the show for 3 s and plays on under what follows, and a lower third goes up with the next beat unless it moves the show to another set. A length the script gives an intermission, the credits, a text card or a title card is kept.
- **Voice-over is read out in both pictures** (`vo`). A script's `NARRATOR:` or `ANNOUNCER:` line is somebody talking and a `SHOT` is a description, but both air as `narration`, so until 2026-12-27 the 3-D picture took a film's voice-over for direction and dropped it. The compiler marks the narrator's lines `vo: true`, the walker holds them for their reading like any line, and the mark goes out on the message and the catch-up. The set (`tv-stage.js` `line`) then reads one in the announcer's voice and captions it, over whatever shot it's holding. The regress fails a saved show that has lost a mark its script has.
- **Joining partway through a line puts that line up at once**, from its top. It used to wait out what was left of the hold with nothing on the screen. A game still waits, because its plays land on the clock.
- **A spoken line holds for as long as it takes to say**: `readSeconds(text, who)` in `client/shared/read-time.js` and `LINE_AIR_MS` (0.55 s, for SIBYL's lead and a breath). It's a fit over counts off the text and the speaker's own pace, to within 0.2 s on a middling line, and `scripts/voice/read-time-smoke.mjs` holds it to what `speak()` schedules, so refit it there when the voice's timing changes. An explicit `holdMs` (sports, the desk) wins. **The voice never compresses to fit** the hold. The `say` result still carries the hold as `duration`, for information.
- **A line that follows a line is sent up to a second early** (`LINE_LEAD_MS`), so it's waiting in the set's queue when the voice stops. Sent on time, it arrived on the first tick after it was due and the voice stood waiting for it.
- **The client CHAINS spoken lines; the hold is an estimate, not a metronome** (`tv.js`, `_speakNow`/`_pump`). Arriving lines queue and are spoken the moment the previous utterance ends, driven by the real `duration` speak() hands back. Speaking on arrival would cut the last line off mid-word, because `AudioEngine.speak`'s first act is `cancel()`. On the air the silence from one line to the next is about half a second.
  - **Long lines are split** to ≤220 chars on sentence → clause → word boundaries (three cascading levels, because the corpus contains a 585-char crawl punctuated only with middots that the first two don't touch). This is internal to the voice — the caption is still one message. Note it bounds the *utterance*, *not* the total: splitting does not make a long line take less time to read, so it does not by itself fix an overrun.
  - **A spoken line is not DISPLAYED until the voice is free to read it.** Caption and audio are delivered together, so the text can never run ahead of the speech. `_deliverQ` holds whole messages; `_pumpDeliver` releases the head once the voice falls silent, then renders and speaks it.
    - **Order is preserved absolutely.** Once anything is waiting, *everything* queues behind it, including a title card or ticker that has nothing to say, or the picture would overtake the line it belongs to. Overlays keep their place too (`takeOverlay`): a camera cut, a mark or a caption that leads into a line waits for the voice, and a graphic that comes with a line goes up when the line does. The score-bug and a game's payloads keep their own clock.
    - **With the voice off, nothing waits.** `_voiceLive` tracks whether the engine actually produced sound (it returns nothing when muted, disabled, or blocked by autoplay policy). The moment a read comes back silent, every held caption is released and display reverts to the server's own timing. A muted set never sits waiting on a voice that will never speak.
    - `catchUp` — the beat already on air when you tuned in — is shown but never narrated, so it never waits either.
    - A `DELIVER_MAX_WAIT_MS` backstop (20 s) shows an old message regardless, so a stuck voice can't leave the screen dead. Normal operation never reaches it.
  - **Drift is bounded at scene beats only.** The client paces off its own voice while the graph runs on the server clock for every viewer at once, so it can fall behind. If the oldest unspoken line has waited more than `RESYNC_MS` (7 s), the queue sheds down to the freshest line, but *only* on a non-spoken message (title card, ticker), because that's where the picture changes and a lost beat is invisible. Never mid-scene, never mid-word. What the shed entries did to the stage still happens. It's there for the worst case, not for normal running.
- **In-memory only**: `channelRuntime`, `zoneTunings`, `newsQueue`, `graphicsCache` — all rebuilt on server restart from DB. News queue starts empty on restart.
- **Graphics cache**: holds `id`, `name`, `type`, `content`. `type` is used by `title_card` and `off_air` to set the correct wire style (`'svg'` vs `'ascii_art'`), which the client uses to pick `innerHTML` vs `textContent` rendering.
- **VINE vs flat list**: runtime prefers `broadcastGraph` when present. Both are saved independently.
- **NPC presence requires `studio_zone_id`**: if not set, presence checks are skipped — the broadcast runs regardless of NPC location.
- **Blackboard lifetime**: one per channel, persists across ticks, resets when the active `broadcast_id` changes.
- **SVG title cards**: 640×360 is the recommended canvas size (and the Vector editor's default).

## Cluster Puck's faces

A CPhL player or official has the sculpted figure's face ([sculpted-figure.md](proposals/sculpted-figure.md)): gl/arena-heads.js draws the sculpted head at his weight with gl/face-paint.js in place of the atlas. A medic keeps the atlas, because the paint is a man's face and a medic can be anybody (`paint` in rink/faces.js). His head shape, weight and facial hair come off his name, so he's the same every night, and the facial hair follows the layout's beard.

The head has the same triangles as the one it replaced at each of its three levels, so the broadcast pays nothing. His lower face is lifted to thirds in the vertex shader (`uFaceUp`), and the head sinks by as much (`FACE_UP` in gl/arena-mesh.js) so the chin stays at the strap. There are no real eyes: the camera never gets close enough through a cage to justify them.

The sculpted nose and chin reach further, so the cage stands 0.03 ft further out and a keeper's mask is moulded over the sculpted heads too. The arena smoke measures the fit against every head shape, so run it after moving any of those numbers.
