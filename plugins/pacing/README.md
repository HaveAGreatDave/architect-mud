# pacing

**Purpose** — paces player movement so the large world feels large. Two layers: a
short walk cadence (a per-step cooldown via a `registerMoveGate` gate) that paces
travel, and a `sprint` toggle that spends stamina per step for a faster burst
cadence, auto-dropping you to a "winded" walk when stamina runs low. **Roads (and
marked arteries) halve the cadence (`ROAD_SPEEDUP=2`)** so travel along the street
grid is ×2 — the same grid the GPS router prefers; open water is impassable
(handled upstream by the `engine:water` move gate). A too-fast step
is **queued, not rejected** — type `n n n e` and you're walked along at cadence
instead of hitting a wall of errors. System-driven relocations
(`opts.bypassEncumbrance`) and drained steps (`opts._pacingDrain`) are exempt.

## Registered verbs

- `sprint [on|off]` — toggle sprint (bare `sprint` flips it). Refused while winded
  (until stamina recovers to `WINDED_RECOVER`) or below `SPRINT_FLOOR`.

## Events consumed

- `zone.entered` — after a committed move: stamps the cadence clock
  (`player._lastStepAt`), and on a sprint step deducts `SPRINT_COST` stamina, trips
  the winded transition below `SPRINT_FLOOR`, and pushes the `sta` HUD bar via
  `sendToPlayer`. Skipped for system moves (`opts.bypassEncumbrance`).

## Exported

- `stepCadenceMs(player)` — how long one step takes this player right now: gear
  (walk/run/sprint) times the tile underfoot. This is the game's step clock and the
  only one. Anything that walks a player **automatically** paces itself off it rather
  than inventing a cadence that drifts the moment these consts are tuned — the live
  `home` walk in `plugins/pinch` is the first caller. Note such a walker's own steps
  should stay `bypassEncumbrance`: it is already pacing them, and the gate below would
  otherwise pace the same walk twice.

## Move gate

- `pacing:cadence` — a step that arrives before the walk/sprint cooldown elapses is
  enqueued (`player._moveQueue`, cap `MAX_QUEUE`) and the gate returns a **silent**
  block (`{block, silent}` → `cmdMove` returns null, no error line). A self-scheduling
  drain replays each queued step through `cmdMove` at cadence, pushing the result via
  `sendToPlayer`. A wall (locked door, encumbrance, no exit) ends the run and drops
  the rest of the queue. Exempt for `opts.bypassEncumbrance` and drained
  (`opts._pacingDrain`) steps.

### Foot transit on the street
On the open world grid (`map_world`, z 0) a step waits before it lands instead of after
(docs/proposals/foot-transit.md). A step from a standstill starts a transit
(`player._transit`, `{ from, dir, t0, dur, gear }`), says "You head north." and is queued
to land at `t0 + dur`; until then you're still in the room you left. `dur` is
`FOOT_STEP_MS` in `client/shared/world-scale.js` (walk 3 s, run 2 s, sprint 1.2 s), fixed
when the step sets off. A road doesn't shorten it; rough ground (`speed_mult` under 1)
lengthens it. A GLASS footstep (`opts.footTo`) isn't held: the walker has already
covered the ground at the same pace. `server/engine/street-actors.js` sends a walker in
transit at the tile they're heading to with `d`, the ms left, so GLASS walks them there.
Indoors the old cooldown after the step still applies. The core regress suite turns
transit off (`_test.setTransit(false)`), since its moves must land at once.

### A queued step belongs to the room it was queued in
The queue is intent about *one place*: "from where I am now, go north." So the drain
refuses to run it anywhere else, and drops the whole queue when:

- the player is **asleep or dissociating** — a mind that isn't in the room doesn't get
  to walk it. Queue steps, lie down, and these used to march the body out of its bed.
- the player is **not where the last step left them** (`_moveQueueZone`). Waking out of
  a dreamscape is the case that found this — you dream-walked north twice, woke, and the
  queued steps came true in the waking room — but a jail booking, a respawn and an admin
  teleport all had the same shape.
- the player is gone or downed (never sleepwalk a corpse), or a step hit a wall.

## Transient player state (in-memory, never persisted)

- `player._lastStepAt` — epoch ms of the last committed step (cadence clock)
- `player._sprinting` — sprint toggle
- `player._winded` — set on auto-drop; blocks re-enable until `stamina >= WINDED_RECOVER`
- `player._moveQueue` — pending `[{direction, opts}]` steps
- `player._moveQueueZone` — the zone the queue was opened in; the drain drops the queue
  if the player is somewhere else by the time it fires
- `player._moveTimer` — the armed drain timeout handle (or null)
- `player._transit`: the street step in progress, or null

## Tunables (module consts in `index.js`)

`WALK_COOLDOWN_MS=900`, `SPRINT_COOLDOWN_MS=350`, `SPRINT_COST=8`,
`SPRINT_FLOOR=15`, `WINDED_RECOVER=40`, `MAX_QUEUE=12`, `ROAD_SPEEDUP=2` (indoors only).
The street's step times are `FOOT_STEP_MS` in `client/shared/world-scale.js`.

## Dependencies

None. Reuses the existing stamina resource (`players.stamina`/`stamina_max`, the
`sta` HUD bar, and the `resourceTick` regen in `server/engine/gameLoop.js`).
