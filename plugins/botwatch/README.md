# botwatch

**Status:** built.

Watches the timing of typed commands and lists players whose timing looks scripted. It flags; staff decide. Nothing is stored, and a restart forgets everything.

## Signals

- **metronome**: over the last 60 gaps between commands (40 at least), the spread is under 15% of the mean and the mean is under 15 s. People don't type that evenly.
- **no_rest**: commands have kept coming for over four hours with no break of three minutes.

Silent commands (the client's own auto-repeat) don't count. A break of three minutes clears both signals.

## Reading it

`GET /api/botwatch` with a dev or admin token returns everyone seen in the last hour, flagged first, with `samples`, `meanGapMs`, `cv` and `awakeMin`.

## Related

Signup friction is in `server/api/bot-guard.js` (Turnstile and the daily new-account cap), and the first-hour hold on transfers is `newAccountVerbGate` in `server/engine/guest.js`.
