# cosmetic-machine

**Purpose** — the MORPHEX 9000 BioSculpt terminal: the body-customization panel. Also the machine chargen walks you through in the prologue.

## Commands
- `morphex` / `makeover` / `biosculpt` — three names for one handler.
- `morphex face <part> <value>`, `morphex tattoo <place> <design|none>` and `morphex ink <colour>` change the face, the tattoos and their ink, kept in `appearance_data` (`face`, `tattoos`, `ink`). The values, and the hair styles, are `client/shared/morphex-catalog.js`, which the pod and the figure read too. A place sells the figure shader's own small marks first, then the painted flash that fits there: twenty classic designs (panther, dagger and rose, sacred heart, swallows, eagle, tribal, a Polynesian band and the rest) drawn in `client/shared/tattoo-art.js` into one atlas the shader wraps round the arms, across the chest and back, and on the side of the neck (`tattooArt`, five bits a place). A flash design that shares a name with an old mark there is sold as "<name> piece".
- `morphex closed`: the client's silent report that a chargen panel was dismissed by its ✕ or backdrop. Returns nothing.

## Events
- Emits `cosmetic.opened` on every open, `cosmetic.closed` on that report, and `appearance.changed` on every change. The prologue opens its first door on `cosmetic.opened`, so a new player never has to change anything to leave The Inbetween.

## Specialized actions
- `use` — the engine furniture router opens the panel via the `cosmetic.open` Action.

## Discovery
All three verbs are **panel-reached**: the tag-gated `use` action surfaces on examine and opens the panel. The furniture must carry `flags.cosmetic_machine` for the `use` hint to appear at all.

## The pod
The ground floor of the clone facility has the MORPHEX as a pod you step into in the room walked in GLASS (`look.pod` on its row, `client/game/js/panels/room-morphex.js`). Its menu sends the same verbs. `client/shared/player-figure.js` turns a player's appearance into the close-up figure's keys, so what you buy shows on your body to everyone in the room.

`morphex height <cm>` (150 to 205) sets how tall you stand. Since 2026-12-24 `playerFigure` writes it as the figure's `height`, in metres to the crown, the key an NPC's `flags.figure.height` is. Before that it only went into the weight, so the slider changed your build and not your height. The pod draws the draft at its height and its camera follows the head. What else reads a height is in [hd-figure.md](../../docs/proposals/hd-figure.md#height).

Since 2026-12-24 the Shape sliders include `legs`, `torso` and `mass` (muscle size), the Face sliders include `nosewidth` and `mouth`, and `morphex shape frame <sort|none>` picks a frame for your sex. They're catalog entries, so the pod and the podium list them without code of their own; `mouth` is in `FACE_PAINT`, since it's paint and not part of the head's key. The Face menus also sell `freckles`, `moles` and `makeup`, and the Face sliders `skew` (jaw set) and `bend` (nose line). Each is the key an NPC rolls: see [One list of options](../../docs/proposals/hd-figure.md#one-list-of-options).
