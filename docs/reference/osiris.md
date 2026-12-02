# OSIRIS: the cockpit skin

**Status: phase 1 built (desktop). Phones, the floating panels and a heading tape on the 3-D monitor are design.**

OSIRIS (Onscreen Spatial Interface & Retro Information System) is a skin over the THOMAS client. It has the same panels, the same ids and the same code as the classic client, restyled as a cockpit: steel plates, recessed monitors, keycaps, rocker switches. A player turns it on in Tablet → Settings → Interface → Cockpit. It's desktop only: with the compact flag set (a phone or a touch tablet), the client stays classic whatever the setting says.

Nothing on screen says OSIRIS. The header still reads ARCHITECT, and the setting calls it Cockpit. The name is for the code and the docs.

## Files

| File | What it does |
|---|---|
| `client/game/osiris.css` | Every rule, under `:root[data-skin="osiris"]`. Fetched with `loadCss` the first time the skin comes up, so a classic player never loads it |
| `client/game/js/osiris.js` | Turns the skin on and off, adds the hardware the classic client has no element for, keeps the layout attributes and the frame up to date |
| `client/game/js/osiris-frame.js` | Measures the panels and draws the chassis as one SVG image |
| `client/shared/settings.js` | `skin: 'classic' \| 'osiris'`; `applySettings` calls `window._applySkin` |
| `client/game/js/main.js` | `window._applySkin`, which imports `osiris.js` on first use and keeps main's `settings` copy in step |
| `client/game/js/panels/tablet-os.js` | The Interface row in Settings (`desktopOnly`) |

## Colour

Every colour comes from the theme, so all 32 themes and every custom palette work:

- The theme's `--accent` lights the workspace: the log, the room monitor, the header wordmark, the rocker windows and the guarded switch.
- The theme's `--cyan` lights the sidebar and the readouts. It's the second colour.
- The theme's `--orange` is used for the hazard tabs and the gauge's warm end.
- The steel is `--bg3` mixed with a fixed gunmetal, plus 5% of the accent, so it takes the theme's tint. A light theme gets light steel.

`osiris.js` sets `data-osx-tone="light"` on `<html>` when `--bg` is light. That turns off the phosphor glow and switches the keycaps and the rockers to their pale versions.

**A `color-mix()` whose parts don't add up to 100% has transparency.** `color-mix(in srgb, steel 80%, #fff 12%)` comes out 92% opaque, and the client's own dark key colour showed through the caps on a light theme. Leave the second percentage off, or make the two sum to 100.

## The chassis

`osiris-frame.js` reads the rectangles of the header, its four windows, every `#sidebar > .sidebar-section`, `#output`, `#area-pane`, `#bottom-input-wrap` and `#input-area`. Around them it draws:

- steel plates with chamfered corners
- a dark lip at each screen's edge
- the screen's light spilled onto the bezel
- neon edges in the accent (workspace) or the second colour (sidebar)
- hex bolts
- a braided cable run down the gutter between the sidebar and the workspace

The SVG becomes a blob URL and the background image of `#osx-frame`, which is fixed at `z-index: -1` behind the page.

**It's an image, not inline SVG, on purpose.** Filters in inline SVG are re-run whenever anything over them repaints, and the log repaints all the time. An SVG image is rasterised once and is then a bitmap. The cost is that an image can't read CSS variables or webfonts, so `themeColours()` resolves every colour to `rgb()` with a probe element, and the frame carries no lettering.

The frame is rebuilt about 90 ms after a layout change settles:

- a `ResizeObserver` on the panels
- sidebar mutations
- `data-theme`, `style`, `data-sidebar`, `data-pane-claimed` and `data-motion` on `<html>`
- the body's class (seat and depot modes)
- a window resize

It never rebuilds per frame. The new image is decoded before it replaces the old one, so the frame doesn't flash.

## Layout

- **Room text:** the log monitor is on top, the room monitor below it, and the deck at the bottom. This is flex `order` on the existing children of `#output-container`, so every other rule that reads them still applies. `#look-resize-handle` is hidden. The seam (`#osx-seam`) shares the column out instead: drag it to resize, and double-click to reset. The height is kept in `localStorage` (`osx_log_h`).
- **A view in the pane** (`data-osx-view="wide"`): `#output-container` becomes a grid. The log narrows to the left (`clamp(260px, 30vw, 560px)`), the room pane becomes the big monitor, and the deck runs along the bottom. It turns on when an app claims the pane (`data-pane-claimed`) or a canvas, `.fl-root` or `#room-stage` is in `#area-content`. A seat or depot that hides the log hands the pane the whole width.
- **Log rung** (`#output-container.log-rung`): one monitor holding the log, and nothing else.
- `#area-pane` loses its auto-fit and saved height in OSIRIS (`height: auto !important`). The monitor shows the description, and the seam sets the split.

## Controls

Every control drawn on the deck does something real.

| Control | Does |
|---|---|
| PACK | Sends `inventory`: your pack in the log |
| 3D | Clicks the d-pad's room button (`.dpad-room-btn`): the world in 3-D where you stand, and shut again. Lit while that button says `open` or a walking view is in the pane |
| TABLET | Opens the tablet (`sendCmd('tablet')`), or shuts it. Lit while `#tablet-os-overlay` is mounted |
| MUTE | Flips `audio.enabled` in the settings and applies it; unmuting at near-zero master sets it back to 0.4. Lit while muted |
| CLASSIC | Behind a flip-up cover, coloured with the accent. The first press lifts the cover, which drops back after 4 s. The second saves `skin: 'classic'` and applies it |

The rockers read their state from the client, not from their own last press.

The keycaps are the client's own buttons, restyled: the header buttons, the d-pad, the minimap's buttons, the smart bar and the quick commands. The deck keeps a 46 px margin on the right for the support button (`#bmc-btn`), which is fixed in that corner.

## Motion

Nothing loops. The skin moves on its own twice, and only once each time:

- **Power-on:** when the skin comes up, the monitors open from a line in sequence. The `osx-boot` class sets a delay per screen with `--osx-d`.
- **The swap:** when the room pane changes shape, the workspace monitors close and reopen in about 300 ms (`osx-swap`).

Both are skipped under Motion off or `prefers-reduced-motion`. The light that follows the mouse (`#osx-light`, a `soft-light` gradient under the monitors, and the glass sheen in each monitor's background) is driven only by the pointer. It writes nothing while the pointer is locked for mouse-look, and it's off under Motion off.

## Accessibility

- `#output` is still the only live region.
- The frame, the light, the seam, the gauge and the optic marks are `aria-hidden`.
- The rockers and the guard are real buttons with `aria-pressed` and labels.
- The Share Tech Mono face replaces the default monospace only while the player is on Monospace. Sans and Readable win.
- The skin's sounds are the client's interface sounds (`ui-sound.js`), under the same switch.

## Checking it

The game page needs a server to log in. To check the skin without one:

1. Serve `client/game` with `/shared` mapped to `client/shared`.
2. Hide `#auth-screen`.
3. Put room HTML from `describe.js`'s classes into `#area-content`.
4. Call `window._applySkin('osiris')`.

Cycle `data-theme` on `<html>` to check themes, and put a canvas in `#area-content` to check the wide layout.
