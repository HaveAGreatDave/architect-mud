# scenes

Cutscenes in the room you walk into. The first one is meeting Rusty O'Toole in his shop.

## What it does

A scene is a `media_graphics` row of type `scene`. Its JSON is a sequence, as the Broadcast Studio writes them (beats, shots, lines, acts, faces), whose set is the room itself: its marks and cameras are in the room's own frame, in metres, as `client/shared/room-layout.js` lays the room out. [client/shared/room-scene.js](../../client/shared/room-scene.js) defines the format and works out who's where and the camera at any moment.

The first time you walk into a scene's room while its `trigger.npc` is there and awake, the server sends `room_scene` with the scene and who's playing each role. Whoever is drawing the room plays it ([client/game/js/panels/room-scene.js](../../client/game/js/panels/room-scene.js)): GLASS on foot on a desktop, the Room Stage on a phone. While it plays the bars close in, each line is captioned and said in the speaker's own voice with their mouth moving, the cast are moved and posed over where the room would have them, you're drawn whole where the scene has you, and your walking is held. Escape skips it.

When it's over the client sends `scenedone <id>` (with `skipped` if it was), which marks it seen in the player flag `scene_seen_<id>`, and types the scene's `then` for you. Rusty's is `talk rusty`, so his dialogue opens on the last shot. A client that can't draw the room answers `scenedone <id> text`, and the scene comes back as prose: each beat's `text` and each line said.

## Verbs

- `rewatch`: a scene you've seen in this room, played again. Everyone in it has to be here.
- `scenedone <id> [skipped|text]`: the client's answer. Not typed by players.

## Writing one

```jsonc
{ "kind": "scene", "zone": "zone_…",
  "trigger": { "npc": "npc_…", "once": true },
  "then": "talk rusty",
  "roles": { "rusty": { "npc": "npc_…", "mark": "crates" }, "you": { "you": true, "mark": "@you" } },
  "marks": { "crates": { "at": [3.35, 9.75], "yaw": 10, "pose": "stand" } },
  "cameras": { "door_hi": { "at": [-5.6, 0.9], "h": 2.75 } },
  "beats": [ { "id": "b1", "shot": { "cam": "door_hi", "frame": "wide", "on": ["rusty"], "move": "drift" }, "hold": 3.6, "act": { "rusty": "stoop" }, "text": "…" } ] }
```

- `u` runs across the room, right as you face its window wall; `v` runs back from the window wall. A yaw of 0 faces `+v`, into the room from the street door. `__labPieces()` in the Room Lab lists where the furniture stands.
- `@you` is where you are when it starts. You never speak.
- A beat's `to` walks a role to another mark, and the beat lasts until they're there. `turn` turns a role to face another role, or to a heading. `look` says who a role looks at; by default the listeners look at whoever's talking and the one talking looks at you.
- `shot`, `say`, `hold`, `act` and `face` are the Broadcast Studio's (see [tools/broadcast-studio/README.md](../../tools/broadcast-studio/README.md)). A close shot aims at standing eye height, so frame a stooping body `two` or wider.
- `text` is the beat in prose, for the log rung.

The check is `checkScene`; a scene that fails it is left out at boot with a warning.

## Not built yet

- The Broadcast Studio can't edit a scene: write the JSON by hand. A Scene tab there (the room as the set, marks dragged on its plan) is the next step.
- Rooms laid out in feet are not supported: the framing works in metres.
- A carried prop (a crate in Rusty's arms) needs a two-handed hold in `gl/figure-reach.js`; he lifts with empty hands for now.
