# voice

**Purpose:** proximity voice, phase 1 of [proximity-voice.md](../../docs/proposals/proximity-voice.md). Players
with voice on hear the others in the same room who have it on. The audio goes between browsers over WebRTC and never
through the server. The server pairs players by room, forwards connection messages between paired players only, and
hands each client its ICE servers. The client is `client/game/js/panels/voice.js`.

## The verb

| Command | Does |
|---|---|
| `voice` | says whether voice is on, and the help |
| `voice on` / `voice off` | the opt-in, kept in `player_flags` as `voice.on` |
| `voice who` | who you can hear and be heard by |
| `voice mute <name>` / `voice unmute <name>` | silences someone for you only, in the browser; the server keeps nothing |
| `voice block <name>` / `voice unblock <name>` | the server never pairs you again, both ways; kept as `voice.blocks` |
| `voice blocks` | your block list |

Hold **F8** to talk, or click 🎙 in the header to leave the microphone open.

## Messages

| Message | Way | Carries |
|---|---|---|
| `voice_signal` | client to server | `{ to, data }`: an offer or answer with its ICE candidates inside, for one paired player |
| `voice_on` | server to client | `{ sid, speak, iceServers }` when voice turns on or the player logs in with it on |
| `voice_off` | server to client | voice turned off |
| `voice_peers` | server to client | `{ peers: [{ id, name, sid, level, speak }], full }`, sent only when the list changes |
| `voice_signal` | server to client | `{ from, sid, data }` |
| `voice_mute` | server to client | `{ id, muted }` from `voice mute` |

A peer's `sid` changes each time they turn voice on or log in, so a client that sees a new `sid` drops its old
connection to them and makes a new one. `speak: false` marks a guest, whom an honest client doesn't play.

## Events consumed

- `voice.signal`: from the WS route; relayed if the two are paired, the data is under 16,000 bytes and the sender is
  inside 60 messages refilled at 4 a second.
- `zone.entered`: the old room and the new room are recomputed. Sync and RAM only, because it runs on every move.
- `player.login`: a player with `voice.on` set gets voice back.
- `player.logout`: voice off, and the room recomputed.

## Config

- `ROOM_CAP` 9: a room's voice group. Each member hears the other 8; the tenth to arrive waits for a place.
- `CF_TURN_KEY_ID`, `CF_TURN_API_TOKEN` (env): Cloudflare TURN credentials for 24 hours, cached per player in RAM and
  fetched again an hour before they lapse. Unset, clients get Cloudflare's STUN alone, which connects most pairs but
  not players behind strict networks.

## Data schema

No tables. `player_flags` keys `voice.on` (`'1'`) and `voice.blocks` (JSON `{ playerId: handle }`). Pairs, sessions,
rate limits and credentials are RAM only.
