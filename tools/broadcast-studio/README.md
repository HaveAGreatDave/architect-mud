# The Broadcast Studio

`npm run broadcast-studio`, then <http://localhost:5190/>. The dev panel links to it under BSM Studio. It's the tool for a show's script and its 3-D sequences. The design and what's still to come are in [docs/proposals/broadcast-3d.md](../../docs/proposals/broadcast-3d.md).

It's a local tool like the Studio and the Modelshop. It binds 127.0.0.1, serves the client's own modules so the preview is what ships, and writes to `content/media_graphics/`. Restart it after adding an NPC.

## The tabs

- **Show.** An entry: the broadcast it airs as, its cast, which sequence plays at each slot, the sample data, and the On air switch. Deadball and Cluster Puck each have one, and The Tonight Show has one that isn't attached to a broadcast yet.
- **Sequence.** The monitor, the storyboard under it and the inspector. Each card is a beat. Click one to edit its camera, framing, move, line, graphics and what's on the set's screen. Space plays from the current beat with ORACLE voicing the lines.
- **Scene.** The set in 3-D, edited in the picture: see [the scene editor](#the-scene-editor). The plan is still under it.
- **Script.** BSM Studio.

## The face reel

<http://localhost:5190/face-reel.html> plays one short scene that asks a face for a plain line, a question, a shout, a joke somebody listens to, a mood at two strengths and one that changes. Watch it after any change to the faces, with the sound on and off. **as it was** plays it with moods at full strength and nothing on the stressed words. `?sheet=15.6,18.5` draws stills at those seconds instead, for a page that runs no animation frames. It's in no show and writes nothing.

## The scene editor

The Scene tab ([scene.js](scene.js)) is the set as it airs, lit and peopled by the sequence player, seen through a work camera you move yourself, with everything on it picked and moved in the picture. It writes the same documents the forms do, through `editable`, so on a skin a change still lands in the skin's `parts`, `marks` or `cameras`.

- **The view.** Drag on nothing to orbit, right- or middle-drag to pan, and the wheel zooms to the cursor. **Top**, **Front** and **Home** set it, **Through a camera…** looks through one of the set's cameras, and on a sequence **Shot** is the beat's own shot. Picking a camera puts an inset through it in the corner.
- **Right-click** opens a menu for what's under the cursor (frame it, look through it, turn it, copy, mirror, hide, lock, take out), or on bare floor puts a mark, a camera, a lamp or a piece from the Library there. Hovering names what's under the cursor and says when it's fixed, locked or the environment's; a library piece dragged in shows where it'll land; and a piece standing outside the room is outlined in red and flagged in the Outliner.
- **Picking.** Click a piece, a mark, a camera, a lamp, the focus point or a prop. Shift or Ctrl adds to the picks, and clicking again in the same place goes down to the next thing under the cursor. A piece's box comes from drawing it once with the real kit, so the gizmo fits whatever it is.
- **Moving.** Drag a pick across the floor (it snaps to the toolbar's step; Alt for none), turn it by the knob on its ring (15° steps), and lift a lamp, camera, mark or the focus by its arrow. Several picks move together. A template's fixed piece and the environment's scenery can't move.
- **The inspector** has Across, Back and Facing for any pick, Copy beside, Mirrored copy (across the middle of the set, turned to match) and Take out; a camera has Look through and Put it where I'm looking from. Several picks line up across or back, or space out evenly.
- **The side panel.** The **Outliner** lists the pieces, props, scenery, marks, cameras, lamps and focus, with a filter, a hide switch and a lock on each row. Hiding is only for the editor and is never saved. The **Library** is every piece in `SET_PIECES` on shelves by the file it's from, with a search: drag one onto the picture or click it to put it where the view is looking, as a set piece or as a prop. **Dressing** is the environment on the cyc, its time and weather, the props on the stage and the beat's own changes.
- **Stage** in the toolbar picks what the stage is dressed as: the set alone, with a trial dressing that isn't saved, or a sequence on this set at one of its beats, with its cast on their marks. Dressing a beat writes that beat's `dress`, the same SCENE, PROP and STRIKE changes a script makes ([stage-dress.js](../../client/shared/stage-dress.js)), and plays from that beat on: a prop moved at a later beat gets a change of its own there, and one taken off a beat it was already on before gets a STRIKE. A prop dragged near a named spot with Spots on takes the spot's name. In the Sequence tab a dressed beat has ◆ on its card, and its **Stage** group lists the changes and opens the beat in the Scene tab.
- **Undo** (Ctrl+Z, and Ctrl+Y or Ctrl+Shift+Z to redo) covers every tab. A step is the documents one gesture changed; typing makes a step after a pause.
- **Keys.** Arrows nudge 5 cm (Shift 50 cm) along the room axis nearest the screen's; Q and E turn 15° (Shift 1°); Delete takes out; Ctrl+D copies beside and M mirrors; Ctrl+C and Ctrl+V copy and paste at the cursor; Ctrl+A picks every piece; F frames the picks; H hides them and Alt+H shows everything; L locks; T is top, W the work camera and C the next camera. **?** in the toolbar lists them.

The picture is the player's own, through three seams in [sequence-player.js](../../client/game/js/panels/sequence-player.js): `setView` (a camera in place of the shot), `setPip` (the inset) and `restage` (the set built again without reloading the cast, which a drag does at most every 60 ms). The check is `node scripts/shapes/scene-editor.mjs`, in the push gate: every piece has a box to pick, the picking ray lands where the camera looks, the edits write what the readers expect on a set, a skin and a dressed sequence, keys ease and mirror, the reach puts a hand or foot where it's sent on the real rig, and a hand dragged in Pose mode lands under the cursor.

### Posing the cast

**Pose** in the toolbar (with a sequence staged) keys the cast by hand at the beat on the stage, over whatever their act is playing. The skeletons are drawn over the figures, and the Pose tab in the side panel holds the timeline and the joint you've picked ([scene-pose.js](scene-pose.js)).

- **Dragging a joint** in the picture moves it in the plane facing the camera. A hand, foot, knee, elbow or the head pulls the bones up its limb to get there (damped least squares on the rig's own joints, so an elbow or knee only bends); the hips move the whole body. Every change goes in the key at the playhead, and makes one if there isn't one there.
- **The timeline** runs across the beat. Click or drag on it to scrub, drag a key to retime it, and **+Key**, **Delete**, **Mirror** (left for right), **Copy**, **Paste** and **Back to the act** work on the key at the playhead. Each key eases into the next (Smooth, Even, or Hold, then jump). **Ghosts** draws the keys either side.
- **The joint** picked has a slider per axis (a hinge has one, Bend), and a joint past what a body does shows red, with the numbers in the panel.
- **The base** is the act as it plays (the keys ride on it), or its first frame held still.
- **Keys.** K keys the playhead, [ and ] go to the key before and after, comma and full stop step through the beat, Space plays the beat round, and Esc lets go of the joint.

A beat's poses are `pose` on the beat: `{ role: { base: 'live' | 'still', keys: [{ t, ease, bones: { name: [x, y, z] degrees }, root: [x, y, z] metres }] } }`, with `t` from 0 to 1 through the beat and only the turns that differ from the act. [pose-keys.js](../../client/shared/pose-keys.js) holds the sampling, keying, mirror and reach, and `checkSequence` reports a pose for a role that isn't cast, a bone no figure has or a key off the beat. The sequence player lays the keys on the act's clip through the actor rig (`actorPoseAt`, `actorPoseSkin` in [actor3d.js](../../client/game/js/panels/actor3d.js)) and hands the figure the result as `body.posed`, the same seam GLASS's street figures use. None of it goes through ROOM. The broadcast picture itself still renders on `createRoomRenderer` (gl/room-renderer.js) and `figurePeople` (gl/room-people.js); when ROOM is retired the player needs a host of its own, and the poses come with it unchanged.

## The action desk

What an action film needs is in the Sequence tab's inspector, under **Action**. An ordinary sequence becomes a staged one the first time you use it: everybody on a mark is put there by a cue, and from then on only people a cue has placed are on the set.

- **Cues.** Each beat has a list of what happens in it, and when. There's a button for each kind (people, fighting, effects, camera and light, sound), and each has its own form.
- **A line in the script's words.** Type `RUN Mags to cover after 1s` and it's a cue. The words are in [bsm-format.md](../../docs/bsm-format.md#action-films-as-built).
- **Who's where.** Everybody on this beat, from above, with the way they face and the cameras. Drag somebody and their `PLACE` or their move ends there.
- **Set pieces.** Shootout, fist fight, fall from the roof, lift shaft blast, kick the door in, through the window. Pick who and where, and it drops in as ordinary beats to edit. They're `SET_PIECE_KITS` in [stage-action.js](../../client/shared/stage-action.js).
- **Find a clear shot** tries the angles round whoever the shot is on and takes the nearest with nothing in front of them.
- **Copy as script** puts the beat's action on the clipboard as `.bsm` lines.

A film's picture is written by `build-film.mjs`, so a change made here to `seq_hard_landing` lasts until the next build. Copy it into the script to keep it. **From a script…** reads an action film too.

<http://localhost:5190/film-sheet.html> draws a frame of every beat, which is the quickest way to look over a whole film.

Adding to it: a stunt, a blow, a thing to hold, an effect, a light or a vehicle is a row in stage-action.js, and the desk, the script and the checks read it from there. A new kind of cue is a row in `CUES`, a case in `parseAction` and `cueLine`, and its effect in `foldBeat` if it lasts. Then use it in Hard Landing: the gate fails while the film doesn't.

## The three documents

Each is one `media_graphics` row, with `type` set to the kind and the JSON as `content`, so the content pipeline carries them and there's no new table. [client/shared/sequence.js](../../client/shared/sequence.js) defines them.

- A **set** is a room: its size, pieces, marks and cameras.
- A **sequence** is a set, its roles and its beats. A beat is one shot. A spoken beat lasts as long as its line, so it's a shot list and there's no timeline in seconds to keep in step.
- A **show** is a broadcast's entry.

Each person on a beat has an act (what the body does) and a Face, a mood off [client/shared/expressions.js](../../client/shared/expressions.js) held for the beat (`beat.face[role]`), with a strength beside it from 0 to 1. Left empty the strength is 0.7. On a show's direction track the preview says the line in that mood too, as the TV does.

Text in a line or a graphic takes `{tokens}` from the data. `{a.name}` is role `a`, `{speaker.name}` is whoever has the line, and everything else is what the broadcast sends. A beat can hold several lines and the broadcast picks one. A line with a token the data can't fill is never picked, and a beat left with no line drops out, so a missing fact loses a beat and never airs a hole.

## Templates and skins

A set can be built on another. A **template** (`template: true`, shown as ◇ in the rail) is a room for a kind of show, and its swappable pieces carry a `part` name. A **skin** names its template in `base` and holds only what it changes. `resolveSet` in sequence.js lays one over the other, and the game, the Studio and the gate all draw the result.

- `brand` is `{ name, colour }`. A piece's text reads it as `{brand.name}`, so a template's sign, desk front or lectern shows whatever network the skin names.
- `palette` and `brand` merge key by key over the template's.
- `parts` changes a piece by its part name: fields laid over it, a different `type` to swap it for another piece, or `null` to take it out.
- `pieces` are added after the template's. `marks` and `cameras` merge by name, and `null` takes one out.
- Room, lamps, focus and ambient come from the template unless the skin has its own.
- `picture: 'mono'` shoots the set in black and white (the Colours panel's checkbox): a CSS filter on the stage's canvas, so it costs the renderer nothing, and a copy of the frame for a TV in a room (page-paint.js) takes it too. Standing in a set that's a room (`zone`), you see it in colour. A skin inherits it, and `picture: 'colour'` on a skin turns it off.
- `zone` makes a set a room players can walk into: standing there, GLASS walks the set ([Studio sets are rooms](../../docs/systems-broadcast.md#studio-sets-are-rooms)). Neil's basement is KSAB-TV's Sound Stage B.
- `broadcasts` lists the broadcast ids a skin was made for. It beats the room and the kind, so a show gets its own skin wherever it's staged. A template is never staged as itself, and `uses` and `broadcasts` are never inherited.

The templates: talk show, news desk, morning couch, weather wall, game show (a host's lectern and three lettered podiums), product pitch (a counter and a lit plinth, for adverts and shopping shows), pulpit, kitchen, sitcom living room, and booth. Every studio show that has a broadcast row has a skin. Films and the ride-along don't, because they aren't studio shows.

**The Quiet Hour** (`set_quiet_hour`) is a transmitter's control room in the dark, a set of its own, shot in black and white after The Outer Limits. The Control Voice sits at the console with the Horizontal and the Vertical standing either side of it, each on a mark kept `for` them. Its pieces are in [gl/set-control.js](../../client/game/js/panels/gl/set-control.js): `starfield` (a night sky with a galaxy in it), `oscilloscope`, `tape_deck`, `control_desk` and `signal_rings`.

**A title card fills the picture.** When a script's `TITLE` airs while a show is on its set, the card (an SVG or ASCII graphic) covers the 3-D picture. The line straight after it is read over it if nobody on the set says it, which is how a `SHOT` that describes the card is heard. The next line takes the card down, and from then on the set's video wall shows a still of it that rolls now and then (`card` in tv-stage.js, `liveCard` in sequence-player.js). A set with a bank of screens keeps its own pictures.

**The backlot** is where a film is staged. It's 19 stock sets (`set_film_*`, `backlot: true`), one for each kind of place our films go: an office, a corridor, a stairwell, a bar, a shop, a street at night, an alley, a flat, a rich man's lounge, a kitchen, a works floor, a workshop, a brick tunnel, a civic hall, a yard, a pool deck, the same pool drained, open ground, and grand steps. [build-film-sets.mjs](../../scripts/content/build-film-sets.mjs) writes them, so edit that, not the JSON. Their pieces are in [gl/set-film.js](../../client/game/js/panels/gl/set-film.js). Each set's `scenes` is a list of words with weights. When a film's `SLUG` line airs, `sceneSetFor` in the plugin scores every backlot set against it and the 3-D stage moves to the best one. Words before the pipe count double, and a tie goes to the word further along the place, so a SLUG naming the Prine house and then its kitchen is the kitchen. A SLUG that names nothing keeps the set it's on. A film with a set of its own (Slagball's arena, the Ashway hall) stays on it unless that set has `scenes` too. Before its first SLUG a film is on the street, the only set whose `uses` has `film`. `node scripts/content/build-film-sets.mjs --table` prints the set every SLUG in every film gets; run it after adding a film or changing a weight.

**The booth** (`tpl_booth`) is a presenter in front of a bank of screens (`screen_bank`): a big main screen, a tall one either side, a ticker under the main one and the brand along the top, with an anchor desk on a riser to one side. Each screen shows what the show asks, in `screens` on the set, the sequence or a beat (`{ main, left, right, ticker, header }`), from `title`, `logo`, `weather` (a forecaster's map of the Basin), `temps`, `clock`, `brand` and `ticker`; `ticker` on the set or sequence is the crawl, with tokens. [gl/screen-bank.js](../../client/game/js/panels/gl/screen-bank.js) paints them. Raptor News and DOOMCAST are skins of it, and so is the KSAB5 Booth, its own room east of KSAB5's studio. Where two sets do claim one room, `roomDefault` on one makes it the room's set between shows.

**The Tonight Show** (`set_tonight`) is a set of its own, not a skin, and the most dressed one: its pieces live in [gl/set-tonight.js](../../client/game/js/panels/gl/set-tonight.js), which set-mesh.js spreads into `SET_PIECES`. `cw_skyline` is Coldwater at night as a painted backdrop in layers at their own depths (sky, the Curtain, the far shore, the city, the waterfront, the Basin with the lights broken on it), meant to stand behind a `picture_window` (a panelled wall with a window, or a plain panelled wall at width 0). The rest are `stage_deck` (chevron parquet), `tonight_desk` (lettered, with a mug, cards and a mic), `exec_chair`, `chesterfield`, `wing_chair`, `side_table`, `stage_curtain`, `floor_sunburst`, `floor_star`, `bandstand`, `drum_kit`, `keyboard`, `amp`, `mic_stand`, `truss_grid`, `studio_cam`, `potted_palm`, `arc_lamp` and `bulb_sign`. A piece that stands on a deck takes `lift`, and so does its mark.

In the Set tab, **New skin of…** in the rail starts one. Pick a template piece on the plan to change it: **This part is a** swaps it, ✕ takes it out, **Back to the template's** undoes it, and what you drag or type lands in the skin's `parts`. A template's piece with no part name is fixed. **Light it differently** copies the template's lamps into the skin.

The lit pieces (`sign`, the desks' front lettering, `lectern`, `podium`, `counter`) draw their words in the legend face's strokes (`client/shared/legend-font.js`), so any capital, digit, `-` or `/` reads. Other characters are left as a gap.

## The data

A sports show previews a real simulated game. The **data** menu picks the moment and 🎲 plays a different game, so you see what a line says on a bad night as well as a good one. A beat the game leaves out goes grey on the storyboard. The Tokens list is what the feed knows at that moment. Any other show fills tokens from the sample data on its entry.

- **Only if…** on a beat, a graphic or a slot takes conditions on the data, such as `margin` at least 3, `overtime` is true or `hatTrick` exists. They all have to pass.
- **Slots can share a moment.** The first one whose conditions pass plays, so put special cases above the usual one with ▲ and ▼.
- **Conversations.** A beat can hold several whole conversations in place of one line, and each airing picks one that fits the game. They're one text box: a line is `who (how): words`, where how is a number for excitement from 0 to 1, a mood, an act, or `col=laugh` for what somebody else does. A blank line starts the next one, and `if tied = true` above it says when it can be picked.
- **A table** picks a list under *One row for each* and writes each row as `left: right`, with the row's own fields as tokens: `{player}: {period} {clock}`. The set's screen takes a list the same way.
- **A profile** picks a person under *Who, from the data*, and takes everything else from them.
- **A beat for each row**: `each` (a list) plays the beat once a row, at most `eachMax` (8), with the row's fields as tokens, and `roll` names a clip for the feed to run as it airs (`'{reel}'`). The Studio has no field for either yet, so they're edited in the file; it plays them.
- **Counts in lines:** use the `...Said` facts, such as `{fightsSaid}`, which says "one fight" or "3 fights".
- **`{live.watching}`**, `{live.weather}`, `{live.tempC}` and `{live.hour}` are what's true as a segment airs. They work in graphics. A game's lines are written before it airs.

## Adding to it

- **A framing, a move or a cut** is a row in `FRAMES`, `MOVES` or `CUTS` in sequence.js. A move also needs its case in `shotCamera`.
- **News graphics**: the headline strap, the story card over the anchor's shoulder and the network bug each take a `colour`, the network's accent, so one show is red and the next blue.
- **A graphic** is a row in `GFX` in sequence.js and a function in `DRAW` in [sequence-gfx.js](../../client/game/js/panels/sequence-gfx.js), with its styles in the sibling `.css`. The inspector builds its form from the row.
- **A piece** is a row in `SET_PIECES` in [gl/set-mesh.js](../../client/game/js/panels/gl/set-mesh.js). The set editor offers it from there.
- **A fact** is a line in [sports/facts.js](../../plugins/broadcast/sports/facts.js), and it's in the Tokens list from then on.
- **A kind of show** is a row in `SHOW_KINDS` in sequence.js: its moments, its usual roles, the tokens its broadcast fills (the sample a new entry starts with) and the `Stage for` word its sets take. The Show tab's **Kind of show** picks it, and the slots' **When** offers only its moments. Sports calls `open`, `break` and `close` for the desk, and `booth_open`, `booth_break`, `booth_cut` (a rare cut after a big play, with `{cut}` saying which kind) and `booth_end` (how it was decided) for the callers in the ground's press box; the talk show calls `open` (in place of the greeting at the desk) and `close` (before the sign-off); news calls `open` in place of the anchor's intro, with the lead story's `{headline}` and a `stories` list, `story` in place of each feature story's lead-in (with `{headline}`, `{body}`, `{byline}`, `{n}`, `lead` on the first, and `turn`, `a` or `b`, for whose story it is), and `close` in place of the outro; the morning show calls `open` in place of its cold open and `close` in place of its sign-off. Weather and game shows have no moments yet, so they only play behind the 3D button.
- **A cast member the world doesn't hold**, such as a news anchor who's only a name in the script, is cast as a token: `{anchor}`. The Cast menu offers the kind's `castTokens`; the name comes from the broadcast's data and nobody's schedule changes. Only a sports show's cast is kept at work while a slate is on.
- **A new moment** is a place in the broadcast's assembler that calls `deskSegment` with it, and a row in its kind's `moments`, in the same change. The gate fails a slot at a moment its kind never calls.

**A studio show** is a scripted show written for one set, so it plays on the TV's 3D button with nothing improvised. Its skin lists the broadcast, keeps a mark `for` each billed name (`@billing`) and gives each one `looks.sex`; its `CAM` numbers stay within the set's cameras; and every stage direction is a verb `actOfLine` knows that the person can do on their mark (nobody shrugs sitting down). `node scripts/content/build-studio-show.mjs <file.bsm> <broadcast id> <set id>` checks all of that and writes the broadcast row and its title card. A script with `@type live` and an `@location` is built the same way but acted by its cast in that room, as You're Not Gonna Believe This Shit is on Sound Stage B. A studio room can host several shows: its own bare set is `roomDefault`, each show's set names the room in `zone` and lists its broadcast in `broadcasts`, and the room wears that set while the show is on air there (`roomSetFor` in plugins/broadcast/index.js). There are three: Arrears (a sitcom on `set_arrears_living`), Everything Must Go (REPO-TV's shopping hour on `set_everything_must_go`, with a `phone_bank` of lit lamps at the back) and Last Orders (a bar sitcom on `set_last_orders`, the backlot bar with a lit `jukebox`). Those two pieces are in set-film.js and face the cameras at yaw 0.

### A direction track

A studio show's **direction track** is a sequence with `airs` set to its broadcast's id: one beat a line, on the show's set, its roles labelled with the names the lines air under. `build-studio-show.mjs` writes the first draft as `seq_<broadcast id>`, with the shots the `CAM` lines give and the faces the words give ([bsm-format.md](../../docs/bsm-format.md#what-the-3-d-stage-reads-as-built)), and never overwrites it after that unless you pass `--retrack`. Open it in the Sequence tab and polish it like any sequence: a reaction cut, a face, a pose keyed by hand. Save and push, and the TV's stage follows it as the show airs (`trackFor` in plugins/broadcast/sequences.js, sent as `track` with the stage). A beat is matched to the line it says, so a line you rewrite in the script after the track loses its beat and is read from the script again; run with `--retrack` after a big rewrite, which throws away the polish. Arrears, Last Orders and Everything Must Go have one.

A regular script becomes a sequence with **From a script…** in the rail: each spoken line a beat on the last `CAM` line's shot, each speaker a role on the set's next mark.

## Files

**Export** writes one `.broadcast.json` holding what's open and what it needs: a show takes its sequences and their sets. **Import** reads one back, and asks before replacing anything. **Save** writes to `content/`. Nothing reaches the game until it's pushed.

## Putting a show on air

Turn on **On air** on the show's entry, save and push. Its segments then play at their moments as part of the broadcast, in 3-D on the visual rung and as text on the others. Deadball and Cluster Puck are on air.

A show with no entry still plays in 3-D behind the TV's **3D** button, on the set the server picks for it (`stageSet` in plugins/broadcast/sequences.js): a skin that lists the broadcast, then a set that is the **room it is**, then one whose **Stage for** list (`talkshow`, `news`, `default`) has its kind, then the default.

The checks are `node scripts/shapes/sequence.mjs` and, for action films, `node scripts/shapes/stage-action.mjs`. Both are in the push gate.
