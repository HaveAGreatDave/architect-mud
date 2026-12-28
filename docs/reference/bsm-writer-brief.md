# Writing a TV script for Architect: a brief for a model new to it

Paste this whole file to a language model before asking it for a new show. It's self-contained. The full spec is [docs/bsm-format.md](../bsm-format.md); where the two disagree, the spec wins.

---

You're writing a TV episode or a film for Architect, a text MUD set in a post-singularity city called Coldwater. A script is a plain-text `.bsm` file. The server airs it on in-game TVs one line at a time, and the TV's 3D button acts it out on a stage: people stand or sit on marks, cameras cut between them, and they move, gesture and pull faces. You write the dialogue, the camera, the staging and the set.

**The one rule that catches people out:** the compiler only knows the words in this brief. A line it doesn't recognise isn't an error: it airs as text the viewer reads (in a film) or is dropped (in a show). So a misspelt camera word, an invented mood or a made-up command doesn't fail, it just does the wrong thing quietly. Use only the words listed here.

## 1. The voice

- The city talks about horror in the voice of a service that's pleased to help. People treat lethal things as weather and complain about prices.
- People say what a normal person would say there, in one or two sentences, with contractions. No riddles, no speeches, and they don't end every line on a quip.
- Most beats end flat. Save the sting for one or two moments an episode.
- A narrator never winks and never tells the viewer what to feel. Don't explain the joke.
- Keep the profanity light and avoid pop-culture references.
- **No em dashes (the long dash) anywhere** in dialogue, prose, titles or cards. Use a comma, a full stop or a colon. A cut-off line ends in `...`.
- Lengths: a sitcom episode is about 3 minutes on air, 60 to 120 spoken lines. A film is 60 to 90 minutes.

## 2. Which kind of script

| `@type` | What it is | Who's in it |
|---|---|---|
| `scripted` | A recorded show: a sitcom, a sketch, an advert | Real NPCs, declared in `::actors` |
| `live` | A show performed live in the studio by NPCs | Real NPCs, declared in `::actors` |
| `film` | A feature, shown as a recording | Characters by name, declared in `::cast`. No NPCs |

Other types (`news`, `weather`, `sports`, `talkshow`, `morning`, `gameshow`, `sermon`) are a different format: a library of lines the server assembles. This brief doesn't cover them.

## 3. The header

Header lines come first, one per line, as `@key value`:

| Line | Meaning |
|---|---|
| `@broadcast "Name"` | The programme's name |
| `@channel id` | The channel: `ch_7_1782953079593` (KSAB-TV), `ch_5_cinqo` (KSAB5) or `ch_0_vcr` (the VCR). Anything else won't air |
| `@category comedy` | Free label: comedy, romcom, drama, news, overnight… |
| `@length 180` | Running time in seconds |
| `@type scripted` | See section 2 |
| `@host npc_id` | The host, for a live show |
| `@acted` | Performed by NPCs standing in the studio, so the show waits for its cast to turn up. Leave it off a recording and a film |
| `@location zone_id` | Shoot in that room instead of the studio. Rare |

A film adds:

| Line | Meaning |
|---|---|
| `@presents "Company"` | The distributor's card before the picture |
| `@rating "CERTIFIED: …"` | The rating card |
| `@director "Name"` | The "a film by" card |
| `@airtime 21` | The hour it screens, 0 to 23 |
| `@airday Saturday` | The day or days it screens. Leave it out and it screens every day |

Any other `@` line is ignored.

## 4. The cast, and what they look like

### In a show (`scripted`, `live`): `::actors`

```
::actors
@actor npc_frank
@alias npc_frank FRANK
@look FRANK male tall, grey beard, glasses, a brown cardigan, corduroy trousers
@actor npc_donna
@alias npc_donna DONNA
@look DONNA female short dark hair, a red sweater, jeans
::endactors
```

- `@actor npc_id` declares a person. The id must be a real NPC.
- `@alias npc_id LABEL` is the label you write before their lines (`FRANK:`). A label can be two words in Title Case (`Captain Nguyen`).
- `@billing npc_id NAME` is a stage name: the line airs as `NAME says, "…"`, for someone credited only as `PRODUCER`.
- `@look LABEL male|female <description>` is how they look on this show. It's optional; without it they look as the NPC always does.

You don't need an alias when the label is the person's first or last name and only one actor has it (`npc_lucky_chen` answers to `LUCKY` and `CHEN`).

### In a film: `::cast`

```
::cast
JULES | Jules Vane | scavenger | female | tall and wiry, short red hair, green coveralls, work boots
HANK | Hank Kowalski | thermos owner | male | stocky, brown hair, stubble, glasses, a navy parka
::endcast
```

Five columns split by `|`: **label** (what you write before their lines), **name** (what airs: `Jules Vane says, "…"`), **role** (a note, never aired), **sex** (`male` or `female`) and **looks** (a description). Only the label is required. Never put an `npc_` id in `::cast`.

### Writing the looks

The description is read for these words and nothing else, so use them plainly, separated by commas:

| What | Words it knows |
|---|---|
| Height | `tall`, `very tall`, `towering`; `a short man` / `a short woman`, `very short` |
| Build | `thin`, `skinny`, `wiry`, `lean`, `slender`; `gaunt`, `bony`; `big`, `broad`, `stocky`, `burly`, `solid`; `heavyset`, `stout`, `portly`, `fat` |
| Hair | `blonde`, `platinum`, `ginger` or `red hair`, `auburn`, `brown hair`, `dark hair`, `black hair`, `grey hair`, `white hair`; `bald` |
| Face | `beard`, `long beard`, `trimmed beard`, `stubble`, `clean-shaven` (men only); `glasses` |
| Outer clothes (the first one named) | `coat`, `trench coat`, `overcoat`, `parka`, `duster`, `raincoat`, `bomber`, `jacket`, `blazer`, `suit`, `gilet`, `hi-vis`, `coveralls`, `lab coat`, `uniform`, `jersey`, `hoodie`, `sweater`, `cardigan`, `turtleneck`, `flannel shirt`, `waistcoat`, `t-shirt`, `tank top`, `dress`, `gown`, `robe`, `poncho`, `cassock` |
| Legs | `jeans`, `trousers`, `khakis`, `chinos`, `cargo trousers`, `shorts`, `skirt`, with a colour |
| Feet and head | `boots`, `work boots`, `trainers`, `sandals`, `heels`; `cap`, `beanie`, `hat`, `hard hat` |
| Colours | `red`, `crimson`, `maroon`, `rust`, `orange`, `mustard`, `yellow`, `olive`, `green`, `teal`, `khaki`, `navy`, `blue`, `purple`, `pink`, `grey`, `charcoal`, `black`, `white`, `cream`, `beige`, `brown`, put before the thing they colour |

Anything the words don't say is rolled for them, so a short description is fine.

## 5. The body: lines that air

| Line | What it does |
|---|---|
| `LABEL:` and, on the next line, what they say | That person says it. The label sits alone on its line |
| `NARRATOR:` / `ANNOUNCER:` and a line | An unseen voice, read out and captioned. Nobody appears on stage. Words the audience has to hear go here: a `SHOT` is acted, and the 3-D picture never reads it out |
| `SHOT` … `SHOT_END` | Narration describing the picture |
| A plain line of prose | In a film: narration, read by the viewer. In a show: a stage direction for whoever spoke last |
| `ACTION npc_id does something` | A stage direction for that person, one line (shows only). `ACTION` … `END_ACTION` is the block form |
| `ENTER npc_id` / `NPC npc_id` | They come on, or they're on stage without a line (shows only) |
| `WAIT 3`, or a bare `3s` | A pause, in seconds |
| `TITLE graphic_id` | A title card. Define its art with `::asset id` … `::endasset` (ASCII or SVG) |
| `LOWER_THIRD` … `LOWER_THIRD_END` | A caption. The first line is the big text, the second the small |
| `OVERLAY` … `OVERLAY_END` | A text card |
| `TICKER` … `TICKER_END` | A news crawl, items split with ` • ` |
| `MUSIC song_name` … `MUSIC_END` | Plays that song if it exists, with the body as text |
| `♪ distant power lines hum ♪` | A sound described, shown as a line |
| `EVENT APPLAUSE` | A crowd cue: `APPLAUSE`, `LAUGH`, `FADE_IN`, `DISSOLVE` |
| `CREDITS 20` … `END_CREDITS` | Closing credits for that many seconds |
| `TECH_DIFFICULTIES 10` | A fake signal drop, as a gag |
| `ACT 2: The Title` | An act card (a colon, not a dash) |
| `SLUG PLACE \| TIME` | A scene heading, shown as a caption: `SLUG THE OLD PUMP \| 2077 \| DUSK` |
| `INTERMISSION`, `FADE in 2`, `FADE out 2`, `LETTERBOX on`, `LETTERBOX off` | Film structure; they work in any of the three types |
| `END` | The last line of the file |

## 6. The camera

Every camera instruction is one line starting `CAM` and a number, 1 to 4: `CAM <number> <WORD> [on <who or prop>] [slow|fast]`. A shot word on a line of its own (`INSERT battery_rig`, `CLOSEUP on Frank`) isn't a camera line; it airs as text.

| Word | Shot |
|---|---|
| `WIDE`, `MEDIUM`, `CLOSEUP`, `TIGHT`, `EXTREME_CLOSE` | How much of them fills the picture, from the whole stage to eyes and mouth |
| `PUSH_IN`, `PULL_BACK`, `ZOOM in`, `ZOOM out` | The picture closes in on them, or opens out |
| `SNAP_TIGHT`, `CRASH_ZOOM`, `SNAPS_BACK` | A sudden snap in, or back |
| `PAN`, `SWING`, `WHIP` | The camera turns, from slow to violent |
| `TRACK`, `FOLLOW`, `ORBIT` | The camera moves alongside or round them |
| `HANDHELD`, `SIDE_PROFILE`, `OVERHEAD`, `STATIC` | A shaky camera, a side view, from above, locked off |
| `INSERT <prop>` | A prop fills the picture |
| `TWO_SHOT <a> <b>` | Both of them in one picture |
| `OVER_SHOULDER <a> on <b>` | From behind a's shoulder, onto b |

- `on` (or `to`) takes a speaker label or a prop's id: `CAM 2 MEDIUM on JULES`, `CAM 1 PUSH_IN on cake1 slow`. Any other word after the shot word is ignored.
- `slow` or `fast` anywhere in the line sets how quickly the move runs.
- The words of a stage direction move the camera too: "grabs Camera 1 and swings it toward Nguyen" whips to Nguyen, and "lets go of Camera 1 and it drops" leaves it on the floor until the next `CAM`. A narrator line that's only about the camera ("The camera slowly pulls back.") plays as the move and isn't read out.

## 7. Staging: where people stand, their faces, what they do

```
MARK <who> <mark>     walk them to a mark on the stage
MOOD <who> <mood>     the face and voice they keep until their next MOOD
ANIM <who> <act>      play one gesture, once
```

`<who>` is the speaker label (`JULES`, `Captain Nguyen`). In a show you can leave it out (`ANIM shrug`) to mean whoever spoke last; in a film always give it.

**MOOD** must be one of: `happy` `amused` `sad` `angry` `afraid` `disgusted` `surprised` `tired` `drunk` `confused` `annoyed` `skeptical` `smug` `flirty` `stern` `laughing` `crying` `shocked` `thinking` `determined` `bored` `pouting` `grimacing` `kissing` `smirking` `sarcastic`, or `neutral` to clear it. Words that aren't here (nervous, embarrassed, sheepish, smiling) do nothing: pick the nearest (afraid, grimacing, happy). Give each main character a mood when they first appear, and change it at the real turns. A number after it says how strong, 0 to 1: `MOOD DONNA angry 0.4` is trying to hide it and `MOOD DONNA angry 1` is all of it. Leave it off for the usual 0.7, and keep 1 for the biggest moments. A mood holds until that person's next one, so once the moment has passed, write it again with no number (`MOOD DONNA angry`) or change it.

**ANIM** must be one of these, and it has to suit whether they're standing or sitting:

- Standing or sitting: `point` `spread` `slam` `holdup` `flex` `clap` `reach` `grab` `stare` `lens` (looks into the camera, for a deadpan aside) `wink` `leanin` `toss` `adjust` `nod` `look` `laugh` `sigh` `yawn` `stretch` `fold` `tap` `rub` `smoke` `drink` `eat` `pour` `phone` `read` `write` `think` `nails` `shiver` `startle` `handsup` `plead` `scream` `shaken` `slouch` `wait`
- Standing only: `shrug` `wave` `dance` `stumble` `brace` `backoff` `cower` `scan` `wipe` `polish` `stir` `mix` `pint` `wash` `count` `rummage` `cough` `scratch` `whistle` `hair`
- Sitting only: `doze`
- Whole-body: `sitRest` `sitClasp` `sitLean` `sitBack` `sitSprawl` (sitting), `idle` `talk` `listen` `cheer` (standing)

There's no `smile`: a smile is a `MOOD happy`. A stage direction already picks a gesture from its verb ("slams his fist on the table" plays `slam`), so don't add an `ANIM` for the same moment.

A stage direction gives a face as well as a gesture: "sighs" is tired, "glares at" angry, "laughs" laughing, "folds her arms" stern, and it holds through that person's next line. A shouted line (several words in capitals, or `!!`) is angry and one ending `?!` is surprised, for that line. So `MOOD` is for the face someone keeps; a passing look is a plain verb in a stage direction.

On a booth set (a presenter in front of a bank of screens), `SCREEN <screen> <what>` changes what a screen shows until the next `SCREEN` for it: `main`, `left`, `right`, `ticker` or `header`, showing `title`, `logo`, `weather`, `temps`, `clock`, `brand`, `ticker` or `off`. `SCREEN main weather` before the forecast, `SCREEN main title` after it.

**MARK** names one of the stage's marks. On the KSAB volume stage (any script with a `SCENE` line) there are four, all standing: `a` and `b` at the front, left and right of centre, and `c` and `d` behind them. People start on the marks in the order they first speak. Never move someone onto a mark someone else is on. `MARK <who> standup` and `MARK <who> seat` only mean something on a talk show's set; elsewhere they do nothing.

**How many:** about one staging line per 3 to 6 spoken lines, never more than two in a row (each takes a moment of airtime). Never put one between a `LABEL:` and its line, inside a block (`SHOT`, `OVERLAY`, `CREDITS`…), or as the first line of the body. The text-only TV shows none of them.

## 8. Dressing the stage

KSAB-TV's stages are a volume: a curved green screen that can show nearly any place, and a prop store to dress the floor in front of it. A script with a `SCENE` line plays there.

```
SCENE <place>                         what the stage shows, from here on
PROP <id> <kind> [at <spot>] [KEEP]   put a piece on the floor
STRIKE <id>   or   STRIKE all         take it off
```

- **Places:** `green` (the bare green screen, for a joke about the studio), `beach`, `desert`, `forest`, `park`, `city_street` (at night), `coldwater` (the city from a rooftop at night), `office`, `space`. A time or weather after the place (`SCENE coldwater dusk`) is accepted but nothing uses it yet.
- **A new `SCENE` clears the props**, except ones set with `KEEP`. Change scene where the story moves, not every few lines.
- **Spots:** nine places on the floor. `fl` `fc` `fr` are front left, centre and right; `ml` `mc` `mr` the middle; `bl` `bc` `br` the back. `at a` puts it just behind mark a. No `at` means `mc`.
- **Props** are stock pieces; give each a short id of your own so the camera can find it (`PROP pump crates at mc`, then `CAM 4 INSERT pump`). If the thing you want isn't on the list, use the nearest piece and say what it is in the prose.
  - Furniture: `table` `dining_table` `coffee_table` `side_table` `office_desk` `desk_straight` `workbench` `counter` `kitchen_counter` `back_bar` `booth` `chair` `kitchen_chair` `exec_chair` `wing_chair` `armchair` `sofa` `chesterfield` `bed` `barstool` `bench` `park_bench` `lounger`
  - Things: `crates` `filing_cabinet` `fridge` `stove` `jukebox` `crt_tv` `lava_lamp` `floor_lamp` `lamp_post` `street_lamp` `plant` `potted_palm` `tree` `palm_tree` `bush` `rocks` `dumpster` `trash_bin` `beach_umbrella` `beach_towel` `cooler` `surfboard` `motorbike` `convertible` `lectern` `podium` `plinth` `mic_stand` `drum_kit` `amp` `keyboard` `dartboard` `payphone` `red_button` `altar` `candles` `flowers`
- A film with `SCENE` lines stays on the volume stage; its `SLUG` lines are captions only.

## 9. Common mistakes

| Wrong | Right | Why |
|---|---|---|
| `INSERT pump` on its own line | `CAM 4 INSERT pump` | Every shot is a `CAM` line |
| `CAM 5 …` | `CAM 1` to `CAM 4` | The stage has four cameras |
| `CAM 1 PULL_BACK from pump` | `CAM 1 PULL_BACK on pump` | Only `on` and `to` name a target |
| `MOOD HANK nervous` | `MOOD HANK afraid` | Only the listed moods exist |
| `ANIM JULES smile` | `MOOD JULES happy` | There's no smile act |
| `ANIM HANK shrug` while seated | `ANIM HANK sigh` | Some acts are standing only |
| `MARK JULES standup` on the volume stage | `MARK JULES a` | The volume stage's marks are a to d |
| `ACT 1` with a long dash before the title | `ACT 1: The Title` | No em dashes |
| `@channel KSAB7` | `@channel ch_7_1782953079593` | Only real channel ids air |
| An `npc_` id in `::cast` | A name | A film's cast are characters, not NPCs |

## 10. A short example (a show)

```
@broadcast "Neighbors from 14B - Episode 13: The Beach Episode"
@channel ch_7_1782953079593
@category comedy
@length 180
@type scripted

::actors
@actor npc_frank
@alias npc_frank FRANK
@look FRANK male a big man, bald, a floral shirt, khaki shorts, sandals
@actor npc_donna
@alias npc_donna DONNA
::endactors

SCENE beach
PROP umb beach_umbrella at bl KEEP
PROP cool cooler at ml

CAM 1 WIDE
MOOD FRANK happy
MOOD DONNA tired

FRANK:
I brought the good cooler.

CAM 4 INSERT cool slow

DONNA:
That's the bad cooler.

ANIM DONNA sigh
CAM 3 OVER_SHOULDER DONNA on FRANK

FRANK:
It's the only cooler.

MOOD FRANK sad
ANIM DONNA lens

END
```

## 11. Before you hand it over

- Every speaker label is declared: in `::actors` (an alias, or a first or last name) or in `::cast`.
- Every block you opened is closed (`SHOT_END`, `OVERLAY_END`, `LOWER_THIRD_END`, `MUSIC_END`, `END_CREDITS`).
- Every shot is a `CAM 1`–`CAM 4` line, every `MOOD` and `ANIM` is on its list and suits the pose, every `MARK` is a real free mark, every prop id a camera aims at was put on with `PROP`.
- No em dashes, and `@channel` is a real channel id.
- The file ends with `END`.
