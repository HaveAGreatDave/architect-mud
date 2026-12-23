# Proximity voice

**Status: phases 1 and 2 built (2026-12-22): same-room voice with push-to-talk, mute and block; the next room through an
open door, muffled; voices placed on figures in GLASS; and the speaking ring
([plugins/voice](../../plugins/voice/README.md), `client/game/js/panels/voice.js`). Phases 3 and 4 are design.**

Players talk with their own voices to the people near them. You hear someone in the same room clearly, from where they
stand, with the room's reverb on them; someone in the next room through an open door is quiet and muffled; anyone
further away isn't heard at all. Text chat doesn't change.

It costs nothing to run at our size. The audio goes straight between players' browsers (WebRTC), so it never passes
through the Render instance. The server only decides who can hear whom and passes on the few messages two browsers
need to connect. When two browsers can't reach each other directly, Cloudflare's TURN service relays the audio, and
its first 1,000 GB a month are free.

## Who hears whom

The server decides, from RAM, on every move. A client only connects to the players the server lists for it, and the
server only passes connection messages between listed pairs, so a modified client can't listen in on a room it isn't
in.

| Where the listener is | Who they hear | How |
|---|---|---|
| A room | everyone in the same room | `clear` |
| A room | anyone in a room joined to it by an exit that isn't shut or locked | `through`: quieter and muffled |
| A street or ground tile | everyone on the same tile and the eight around it | `clear`, quieter with distance |
| Anywhere | nobody they've blocked, and nobody who has blocked them | never paired |

A shut or locked door is the same answer the minimap already gets from `shutStatus` and `lockedOnLink`
([movement-gates.js](../../server/engine/movement-gates.js)), so a closed door stops voice as it stops walking.

Each player hears at most **8** others. In a crowd the server keeps the nearest 8 (`clear` before `through`, then by
distance), so nobody sends their voice to more than 8 browsers.

## How it's built

### Server: `plugins/voice/`

- **Pairing.** On `zone.entered` (the event, [movement.js](../../server/engine/commands/movement.js)), on
  `player.logout`, and when a door opens or shuts, the plugin works out the hearing set for the player who moved and for
  everyone whose set they joined or left. It sends each changed player `voice_peers`:
  `[{ id, level: 'clear' | 'through' }]`. Nothing is queried; the world Maps hold everything it needs.
- **Signalling.** A thin WebSocket route, `voice_signal`, like `instrument_note` in
  [server/index.js](../../server/index.js): the route only emits, and the plugin forwards the offer, answer or ICE
  candidate to the other player if, and only if, the two are paired. It's rate-limited per player.
- **TURN credentials.** The Cloudflare key stays on the server in two environment variables, `CF_TURN_KEY_ID` and
  `CF_TURN_API_TOKEN`. When a player turns voice on, the server asks Cloudflare for short-lived credentials (24 hours)
  and sends them as `voice_ice`. They're kept in RAM per player until they expire; this is an outbound HTTP call, not a
  database query, and it happens once a day per player at most.
- **Who may speak.** Voice is opt-in. A guest character can listen if they turn it on but can't speak until they
  `register`, for the same reason as `GUEST_DENIED_VERBS` in [guest.js](../../server/engine/guest.js): nothing a guest
  does should outlast them or cost them nothing to abuse. The opt-in and the block list live in `player_flags`, never
  new columns on `players`.
- **The verb.** `voice on`, `voice off`, `voice mute <name>`, `voice block <name>`, `voice who`. It goes in
  `plugin.json`, [plugins.md](../plugins.md) and a `regress.js`. The buttons on the client are this verb.

### Client: `client/game/js/panels/voice.js`

- **The microphone.** `getUserMedia` with echo cancellation, noise suppression and auto gain on. Push-to-talk by
  default, open mic as a setting. The key has to fit [the seat keyboard rules](../systems-display-mode.md), so a seat
  that owns the keyboard doesn't lose a key to it.
- **The connections.** One `RTCPeerConnection` per paired player, opened and closed as `voice_peers` changes. Opus
  audio only, mono, about 32 kbps. The player with the lower id makes the offer, so two browsers never both try.
- **Where a voice comes from.** Each voice goes through a gain, a `PannerNode` (HRTF) and a lowpass filter. The panner
  is placed on the speaker as the client already draws them: their figure in a room walked in GLASS (the room already
  sends `room_pos`), or their figure on the street. `through` closes the lowpass to about 800 Hz and drops 12 dB. In the
  text and log rungs there's no position, so a voice is centred at its level.
- **The mix.** A new SIREN bus, `voice`, beside `music`, `sfx`, `ambient`, `tv` and `ui` in
  [audio-engine.js](../../client/shared/audio-engine.js), with its own slider in Settings → Audio and a send to the
  room's reverb, so a voice in a stairwell sounds like one. ORACLE, Read Aloud and the `ui` bus don't change.
- **A Chrome quirk.** A remote WebRTC stream gives Web Audio silence unless it's also attached to an `<audio>` element.
  Each stream gets a muted one.
- **On screen.** A speaking ring on a player's name and figure, a microphone button in the header, and the mute and
  block on a player's card. Phones get the button; the compact layout has room for it.

## What it costs

| Piece | Service | Cost |
|---|---|---|
| Pairing and signalling | the existing Render instance and WebSocket | a few KB per conversation |
| STUN | `stun.cloudflare.com` | free, no limit |
| TURN relay | Cloudflare Realtime TURN | first 1,000 GB a month free, then $0.05 per GB out |
| The audio | between players' browsers | nothing |

A relayed stream at 32 kbps is about 14 MB an hour for each listener, so 1,000 GB is about 70,000 listener-hours a
month, and only the 10 to 20% of pairs that can't connect directly use the relay. Each player uploads one copy of their
voice per listener: 8 listeners is about 256 kbps up, which any home connection manages.

Cloudflare asks for a payment method before it turns Realtime on, even inside the free 1,000 GB, so the account has a
card on file. Set a billing notification in the dashboard so a month that passes the allowance is noticed.

Nothing new is hosted, which matters because [keepalive.js](../../server/keepalive.js) already spends about 720 of
Render's 750 free hours. [ops-usage-watch.md](../ops-usage-watch.md) should gain a Cloudflare line once voice is live.

If a busy room outgrows 8, the next step is Cloudflare's Realtime SFU for that room only. It shares the same 1,000 GB
allowance, so it adds no provider and no bill at our size. LiveKit Cloud's free plan (5,000 minutes a month, a hard cap)
is too small to run the game on. If Cloudflare drops the free tier, coturn on Oracle Cloud's Always Free VM does the
same job for nothing but upkeep.

## Safety

- **Off by default.** Nobody hears or is heard until they turn voice on, and the first time the game says plainly that
  people nearby will hear their microphone.
- **Mute is local; block is the server's.** A mute silences one player for you. A block means the server never pairs
  you again, in either direction, across sessions.
- **Reports.** The audio never reaches the server, so there's no recording. A `feedback` report filed with voice on
  carries who was paired with the reporter in the last ten minutes, which the server knows.
- **Text-only players.** Someone who doesn't use voice misses what's said in it. Nothing the game needs (a quest, a
  trade, a warning) may be voice only.

## Phases

1. **Same room, centred** (built). The plugin, pairing by room only, signalling, Cloudflare credentials, the `voice`
   verb and bus, push-to-talk, mute and block. Voices at their level with no panning. As built, a room holds 9 (the
   first to arrive), and the 8-nearest cap waits for phase 3. ICE candidates ride inside the offer and answer, so a
   pair costs two relayed messages and a full room stays inside the server's message rate limit.
2. **Placed** (built). As built:
   - `through`: two rooms pair when each has an exit to the other (a facade resolved as a walk resolves it), one way
     through is open each way by `lockedOnLink` and `shutStatus` asked with no viewer, and one of them is indoors.
     Street to street waits for phase 3. The pair carries `dir`, the exit heard through. It's recomputed on a move, on
     `door.toggled` and `door.sfx`, and by a 10-second sweep for locks that change with no event (shop hours).
   - The client plays `through` 12 dB down through a lowpass at 900 Hz, from the room's doorway for that exit, or from
     that compass direction when the room has no plan.
   - Walking in GLASS, `freelook-view.js` hands `voice.js` a scene (`setVoiceScene`, in `voice-scene.js`): the ear, the way you face, each
     figure by id (a room's people records, or the street's drawn walkers) and each doorway. Each voice has its own
     `PannerNode` placed in the listener's frame, so the context's listener and SIREN's spatial listener aren't
     touched: HRTF on desktop, equalpower on a touch screen. The text rungs and seats stay centred.
   - The speaking ring is read off each arriving voice with an `AnalyserNode`, with no server message: a ring on the
     ground under the speaker in GLASS (`voice-rings.js`), and a lit name with 🔊 in a room's "Also here".
   - The room cap stays 9 and `through` peers come on top of it; the 8-nearest cap is phase 3.
3. **The street.** The nine-tile rule outdoors, distance falloff, and the 8-nearest cap.
4. **Crowds.** Cloudflare's SFU for a room past 8, if play shows it's needed.

## Open questions

- Should a radio or phone carry voice to someone far away? That's a call, not proximity, and wants its own design.
- Should voice be filtered by default (a comms crackle, or a vocoder through SIREN) for anonymity and the setting?
- Does a deep-diving or drowning player speak at all?
- What age gate, if any, does voice need on top of the account's?

## Sources

- [Cloudflare Realtime pricing](https://developers.cloudflare.com/realtime/pricing/)
- [Cloudflare TURN FAQ](https://developers.cloudflare.com/realtime/turn/faq/)
- [LiveKit pricing](https://livekit.com/pricing)
