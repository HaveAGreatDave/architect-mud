# The F1 chat

**Status:** Built. Local only.

Press F1 in the game on your own machine. It takes a screenshot, then opens a chat window to send it with a note to the Claude session working on the code. The replies come back in the same window, or as a toast if it's shut.

## Using it

1. Run the game as usual (`npm run dev`) and open `http://localhost:3000`.
2. In a Claude Code session, type `/game-chat`. The dot in the chat window goes green when a session is listening. Notes sent before that wait until one is.
3. In the game:
   - **F1** takes the shot and opens the window. F1 or Esc closes it. On the login screen F1 is already GUEST, so use **Ctrl+F1** there.
   - **Enter** sends, Shift+Enter starts a new line.
   - **Click the picture** to enlarge it, then drag a box round the problem.
   - **Retake** takes another shot with the window still open. **Remove** sends the note alone.
   - **Paste** an image to use that instead of the shot.

After a fix to client code, reload the page. The conversation is still there.

## What goes with a note

The PNG, and a JSON file with the zone, the player, the camera, the element under the mouse pointer, the open windows, the frame rate, recent client errors and the last 30 lines of the log (`collectTelemetry()`, the same data as a feedback report). The contents of password fields are never included.

The picture is drawn from the page's own HTML and canvases, so it needs no permission prompt. It can't show `:hover` or `:focus` styles, or the mouse cursor. If a shot doesn't match what you saw, paste a real one.

## How it's wired

- `client/game/js/main.js` imports `/dev/claude/client.js` when the page's host is this machine.
- [server/dev-chat.js](../../server/dev-chat.js) serves that file and [capture.js](capture.js) from this folder, takes the notes, and hands back the log.
- Everything is stored in `logs/claude-chat/` (gitignored), so it outlives a dev server restart. Pictures are deleted after 14 days.
- [chat.mjs](chat.mjs) is the session's end: `wait` blocks until there's a note, prints it and exits; `say` answers; `history` shows the log.

## Who can send

A note is acted on by an agent that edits code, so the route answers 404 unless the server is a local one, the socket is loopback, the Host is localhost and, for a post, the Origin is the game's own page. That stops a tunnel, the LAN, and another website open in the same browser.
