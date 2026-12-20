# Cluster Puck's players, second edition

**Status: phases 0 to 2 built 2026-12-18 (in the arena behind `RINK_FIGURES.on`, off); the rest is design.** A plan for drawing the CPhL's skaters, goalies and officials with ROOM's close-up figure ([figure.js](../../client/game/js/panels/figure.js)), the same body everybody else in the game has, with real hockey gear built over it, and for the cloth upgrades that gear needs. It follows [deadball-players-v2.md](deadball-players-v2.md), whose decisions table already planned the athlete build "so the CPhL's skaters can take it up in a later project".

## Decided

David settled these on 2026-12-18.

| Question | Answer |
|---|---|
| What the body is built on | ROOM's close-up figure, on the rink's own rig, which isn't changed. |
| How futuristic the gear is | Today's pro gear, built true to it, with a few small 2076 touches at most (a lit trim, a smart visor). It has to read as hockey at a glance. |
| Face protection | Mostly visors: about 85% visors, 10% bare-faced veterans, 5% cages. The rink's `faceGear` roll changes to match on the same single draw, so the sim's random sequence and the play don't change. |
| The jersey in a fight | It comes off over his head, as the rink does now. No fight strap: it's a brutal league. |
| How cloth moves | Damped springs, six a man, driven by his speed and turns. No cloth simulation. |

## What's there now

- **Body:** [arena-mesh.js](../../client/game/js/panels/gl/arena-mesh.js) `buildBody` rebuilds every man on the CPU each frame from the rink rig's 21 joints ([rink/rig.js](../../client/game/js/panels/rink/rig.js)): each limb one loft swept down its joints (`limbRings`), the torso a hull of rings, the kit's profile over its pads. About 3,300 triangles a near skater. It's a port of the 2-D painter ([rink/figure.js](../../client/game/js/panels/rink/figure.js)), which is still the fallback and what the smoke gate drives.
- **Head:** already shared. [arena-heads.js](../../client/game/js/panels/gl/arena-heads.js) draws `actor-head.js`'s sculpted skull and hair with `face-paint` faces; the helmet, cage and visor are built round it.
- **The rig gives positions only.** 21 world-space points (pelvis, chest, neck, head, shoulders, elbows, hands, hips, knees, ankles, toes, and the stick's butt, heel and toe), no bone rotations and no twist. A man knocked flat is a ragdoll of verlet points on the first 18; a cut-off limb is its own piece (`makeLimb`).
- **Fight and injury state** rides on the body's options (`rink/hud.js` `bodyOpts`): `jerseyUp` (the sweater pulled over his head), gloves and helmet off, `faceGear` (`visor` 35%, `cage` 65%), `blood`, `missing` limbs, and his face moving (`expr`).
- **Already figures in the barn:** Ken Raven on the Zamboni ([arena-ken.js](../../client/game/js/panels/gl/arena-ken.js)) and the close-up fans (`crowd-hd.js`). So the arena already links the figure's shader and draws it in feet; the players are the last people in the building who aren't figures.

## What the figure has to start from

- **The body:** the anatomical loft on the 19-bone skeleton, with the fitted torso and thighs (`FIGURE_TUNE.anatomy`, on by default), sculpted hands with jointed fingers, the sculpted head.
- **Clothes are static shells.** A ring of cloth is the convex hull of the slice under it, eased out and draped top to bottom (`ease`, `hug`, `drape`, `flare`); a layer hulls the layer under it; covered skin is dropped. They're skinned to the body's bones with the body's weights, so a sleeve bends exactly as the arm under it.
- **Folds are paint.** `clothFolds` in [gl/figure-hd.js](../../client/game/js/panels/gl/figure-hd.js) darkens folds inside the elbow and behind the knee by how far each is bent (`uFlex`, four channels), and pulls two strokes from each armpit. A long coat's hanging folds are ridges in the mesh with ink up from the hem (`hangFolds`).
- **Only hair and the bust move on their own** (damped springs in [gl/room-people.js](../../client/game/js/panels/gl/room-people.js), `HAIR_SWING` and `JIGGLE`). Cloth never lags, swings or blows.
- **Sport kits so far:** the Deadball `jersey` cut, painted off the park's kit atlas (`kitCloth`); a fan's `hockey` sweater (big and boxy, laced V, sleeve stripes); headgear grown off the skull (`ballcap`, `skullhelm`, `football`, `leather`, `moto`). There's no hard pad anywhere, no gloves of any sport, and no way to lose a limb.

## The plan

### 1. The figure on the rink's rig

`rink/figure-rig.js`, the rink's twin of [diamond/figure-rig.js](../../client/game/js/panels/diamond/figure-rig.js): the rig's 21 points in, the figure's bone rows out. The rig itself isn't touched, so nothing about how the game plays changes (the drawn blade carries the puck and a ragdoll starts from the hands, so a change to the rig is a change to the play).

- **Frames from points.** The pelvis frame from the two hips and the pelvis-to-chest line; the chest from the two shoulders and the chest-to-neck line; the head from neck-to-head and the chest's facing. A limb's frame runs down the limb, and its bend plane is the plane of its three joints (hip, knee, ankle; shoulder, elbow, hand). When a limb is straight its plane is taken from the parent's frame, so it doesn't flip.
- **Lengths.** Each bone is scaled whole to the rig's length for it, as Deadball's is, so the joints meet.
- **Hands on the stick.** The figure's hands close round the shaft (`closeOn` in [gl/figure-grips.js](../../client/game/js/panels/gl/figure-grips.js), the power grip Deadball's bat uses), the hand frame turned onto the line from the butt to the heel.
- **Ragdolls** go through the same derivation from the verlet points, so a man knocked flat is the same figure, flat.
- **Fallback.** Until a man's figure is built (in the worker, `figure-ahead.js`) and the shader has linked, he's drawn as now. Behind `RINK_FIGURES.on`, off until a whole game has been watched, as Deadball's was.

**Built (phase 0).** [rink/figure-rig.js](../../client/game/js/panels/rink/figure-rig.js), its gate [rink-figure-rig.mjs](../../scripts/shapes/rink-figure-rig.mjs) (a 45 s game and every action the rig knows, forced one at a time: about 491,000 checks in 3 s), and the Modelshop's [Rink Lab](../../tools/modelshop/README.md#the-rink-lab-cluster-pucks-players-on-the-figure). What it settled:

- **The rig's man is life-size but built longer.** About 1.83 m bare, the figure's height, but his legs are about 15% longer than the figure's, his arms 18 to 28%, his back 20%, and his shoulder and hip joints sit 5 cm wider each side. A row can only turn and scale a bone whole, so the torso keeps the figure's own shape at `RINK_BODY` (1.05) and each limb starts at the figure's own shoulder or hip and is scaled to reach the rig's elbow or knee. The knees, ankles, elbows and the hands on the stick land on the rig's exactly; the shoulders and hips are the figure's, within 15 cm of the rig's in a hook and much less otherwise.
- **The shoulders and hips keep their tilt.** The chest and pelvis frames are taken from the shoulder and hip lines first and squared up to the spine after, so a punch drops a shoulder. Squared the other way, a hook put the figure's shoulder 15 cm off the rig's.
- **A nearly straight arm's elbow wandered.** The rig's straight arm wavers either side of its line, and taken as it was the elbow's way swung half a turn between frames, spinning the forearm and turning the grip on the stick over a quarter of the time. The bend now counts from about 15 degrees, with a relaxed elbow's way (back and out) below that. In a game a hand turns over on fewer than 3% of its frames.
- **The rig folds some limbs short.** A goalie's stacked pads halve his shins and a hook shortens the upper arm, and scaled whole the figure's leg was half as thick. A limb never goes below `LIMB_MIN` (0.82) of the body's scale, and a forearm or shin held there is pinned at the wrist or ankle so the overlap folds into the elbow or knee, under the pads. 75 of 7,000 poses in the gate hit it.
- **In the lab** fourteen men drawn as the `lite` figure in a game ran at 60 fps (the lab draws nothing else).

**Built (phase 1), off.** [gl/arena-figures.js](../../client/game/js/panels/gl/arena-figures.js) draws the skaters in the arena as the figure, on Ken's figure layer, which the close-up fans already share, so it links no new shader. Turn it on with `__rinkFigures.on = 1`, or tick *arena* in the Rink Lab, which runs the shipping renderer on the lab's world. What it settled:

- **The gear stays the old gear until phase 2.** `buildBody` in arena-mesh.js takes `o.figure` and then builds only what goes round the figure: the skates, the gloves, the helmet with its cage or visor, and the stick. It builds no sweater, legs, arms or head. The helmet fits because the figure's head is placed exactly where the arena put its own (the phase 0 gate holds that), and the hair is one of the two shortest cuts so it stays inside the shell.
- **Who stays on the old body.** Goalies, officials, medics and the crew (phase 4), a man with a limb off or his jersey over his head (phase 5), and any man whose figure the worker hasn't built yet or before the shader has linked. A man is taken or not each frame, so he changes over the moment his figure is ready.
- **What the old head had that the figure doesn't yet:** the rink's moving face (`rinkExpr`), and blood on the face. Both come back in phase 5.
- **The figures are in the ice's reflection** when the bodies are reflected, and in the depth the comic lines are found from, so a line behind a man isn't drawn across him.
- **No new pass over the rig.** The arena hands the figure the joints it already asked the rig for this frame; a second `rigOf` would change the play, since the rig eases against the last call.
- **Cost.** The arena's render, timed in the Rink Lab at 1200 by 760 with ten skaters on the ice, took 9 to 11 ms a frame with the figures on or off, with no difference the timing could show. Phones and the wide shot's coarse level are still to measure before phase 6.
- **Gate.** [rink-figure-rig.mjs](../../scripts/shapes/rink-figure-rig.mjs) section 5 holds who the figure takes and builds the gear round a skater at every detail, with and without helmet and gloves: no sweater, no old head, the visor the same. The rink smokes (37 and 289), the arena smoke and the on-air smoke pass unchanged.

### 2. The gear

Real pro gear, as worn in the NHL today, is the reference (sources in [the bibliography](../reference/bibliography.md#hockey-gear)). A kitted skater is 10 to 15 cm wider at the shoulders and hips than the body under him, nothing but his face shows, and he's almost never upright. Getting those three right is most of what makes him look like a hockey player.

The gear comes in three kinds, each built a different way:

- **Cloth** is the figure's existing shells: the base layer, the socks, the pant shell, the jersey, the neck guard.
- **Pads** are new: rigid shells, each on one bone, that the cloth over them hulls (section 3a). They're what turns the body into the kitted silhouette.
- **Kit pieces** are rigid meshes carried on a bone, as the ballpark's caps and gloves are: skates, gloves, the helmet with its visor or cage, the stick, and a goalie's pads, blocker, catcher and mask.

The skater, inside out. Standoffs are off the skin, in the figure's metres; a number marked ~ is a typical range, not a published one.

| Layer | Kind | From and to | Standoff | What it does to him |
|---|---|---|---|---|
| Base layer | cloth | neck to wrists, waist to ankles | 0 | Nothing shows of it but at the collar with no neck guard |
| Shin guard and knee cup | pad (shin; knee cup on the shin's top) | 5 to 8 cm above the kneecap to the top of the boot | shin ~0.02, knee ~0.035 | The lower leg becomes a straight cylinder with a bulge at the knee. No calf |
| Sock | cloth, taut | boot top to mid-thigh, under the pant leg | rides the guard | The guard's cylinder in the club's colour and stripes, with a tape band below the knee and often one above the boot |
| Pants (breezers) | pad plates (hip caps, thigh guards, tailbone, kidney) under a cloth shell | above the hip bones to just above the kneecap | plates ~0.04 | The biggest change: a wide boxy short, 10 to 15 cm wider at the hips, its leg flared like a bell. Stiff nylon with quilted panels and crisp creases |
| Skates | kit | foot and ankle; the tongue over the guard's bottom 5 to 8 cm | boot ~0.012 | See below |
| Shoulder pads | pad (caps on the upper arms, the chest and back slabs on the chest) | clavicles to the upper belly in front, trapezius to the lower ribs behind | caps ~0.04, chest and spine ~0.025 | Square shoulders and a chest flattened to a slab. Lower-profile than the 1990s |
| Elbow pads | pad (cup on the forearm) | mid-biceps to the glove cuff, no gap | cup ~0.035, forearm ~0.012 | A ball at the point of the elbow under the sleeve |
| Neck guard | cloth | a collar band 5 to 8 cm tall | ~0.008 | Shows above the jersey's collar, black or white |
| Jersey | cloth, loose | neck to mid-pant | hulls the pads | Section 3; the outline |
| Gloves | kit, grown off the hand | fingertips to a flared cuff 8 to 12 cm up the forearm | back of hand ~0.03, finger rolls ~0.022 | Hands 1.5 to 2 times bare size, the cuff swallowing the sleeve |
| Helmet | kit, grown off the skull | the skull, ears guarded | shell ~0.025 | Section below |

**How the layers sit.** The jersey hangs straight down from the shoulder caps with no taper at the waist, in vertical folds below the chest, over the pant waist to mid-pant, its hem rounded with side vents. It's untucked (a tuck has been illegal since 2013-14), bunching at the back now and then. The sleeves are long, run into the glove cuffs and accordion there; the elbow pad pushes a ball out of the sleeve. The sock goes up under the pant leg, and the pant's bell overlaps it by a few centimetres standing; in a deep knee bend the pant rides up and the sock and the knee cup show. The wrist never shows.

**Skates.** A blade holder of two pillars with a cut-out between, the runner about 22 mm tall with 10 to 15 mm of it showing, 272 to 288 mm long for a pro's size, on a 9 to 11 ft rocker. The boot's collar is 15 to 18 cm above the sole, with a tendon guard at the back and the tongue 5 to 8 cm above the collar. The sole is about 6 to 7 cm off the ice, so he stands about 5 cm taller than in shoes, pitched onto the balls of his feet. The rig already puts the steel about 16 cm under the ankle, which agrees.

**Helmet.** A two-piece shell with vents, matte or gloss in the club's colour, a small number decal at the back, clip-on ear loops and a slack chin strap. Grown off the sculpted skull the way the football and leather helmets are (`FIGURE_HATS` in figure.js), and the hair cut back under it (`under`), the hockey flow hanging out at the back. Face protection is one of:

- **visor:** clear polycarbonate from the brow to about the tip of the nose, straight or wave cut, clipped at the temples. Mandatory for new NHL players since 2013-14 and nearly universal now;
- **cage:** wire over the whole face, the youth and college rule;
- **bare:** no face protection, a veteran's choice the rules grandfather.

The visor and the cage stay the arena's own geometry, built on the head bone into its batch (as Ken's glasses are), since the visor is see-through and the figure's shader is opaque.

**Stick.** The arena already builds it from the rig's three stick joints. It gains its tape: black or white cloth tape spiralled heel to toe on the blade, and a tape knob at the butt with a grip 15 to 25 cm down the shaft. The blade's curve is mirrored for a left shot.

### 3. The cloth tech

Every upgrade here goes in figure.js and gl/figure-hd.js as a general feature any figure can use (a coat's hem swings on the street too); nothing in them may name hockey.

**a. Pads under cloth.** A new layer kind, `pads`: rigid shells off a profile, each weighted wholly to one bone so it never stretches across a joint, with its own hard edge in ink. The cloth layer over it hulls the pad, not the body, which is the rule the figure already keeps for layers ("a layer hulls the layer under it"). So the jersey squares off over the shoulder caps and hangs straight from them, and the sock is a cylinder because the shin guard is. Other uses: riot armour, football pads, a biker's back protector.

**b. Cloth on springs.** A few damped springs a figure (`client/shared/second-order.js`, as the hair and the bust already use): the jersey's hem front, back, left and right, and the end of each sleeve. Each is driven by its anchor bone's acceleration and by the apparent wind, the man's own velocity through still air plus the world's wind outdoors. figure.js bakes each cloth vertex a `free` weight, 0 where the cloth is held (a pad, a belt, the shoulders, a cuff in a glove) and rising toward the free edge, and the vertex shader moves it by its spring times that weight. A spring may push cloth out and along but never in past the layer under it. On the ice: at 30 km/h the jersey's back balloons and its front presses flat to the chest, and it swings late through a hard turn. The taut socks and the stiff pant shell get no spring.

**c. Folds at more joints.** `uFlex` grows from four channels (elbows, knees) to eight: each shoulder's raise, the hips' flex and the torso's twist. A raised arm bunches the jersey at the shoulder and pulls the armpit folds; a crouch folds the jersey's belly over the pant waist; a twist lays diagonal folds across the torso.

**d. The hem lifts with the arms.** Moved, not painted: a raised arm draws the jersey's side and hem up toward the shoulder by part of the raise, so a man celebrating with his arms up shows his pants and the jersey's underside.

**e. Stiffness per layer.** Each cut layer gets `stiff` (0 to 1), which scales how much fold paint and spring it takes. The pant shell is stiff (few, crisp creases at the hip and the knee bell); the sock is taut (folds at the ankle and under the tape only); the jersey is soft. The twill numbers, crest and nameplate are stiff patches the folds go round.

**f. The pulled jersey.** A second shape for a top layer, built in figure.js: the back hem drawn up over the head and the front rolled to the armpits. The shader blends to it by `uPull`, so a fight's `jerseyUp` pulls the jersey that's on him. There's no fight strap in the CPhL.

**g. Paint.** Mesh panels under the arms and down the sides, the tape bands on the socks (clear tape as a thin gloss band, coloured tape as a stripe), the jersey darkening with sweat as the game goes on, ice spray on the pants and socks, and blood where the body's `blood` puts it.

### 4. Kits

The club's kit stays `W.kits` (`jersey`, `trim`, `pants`, `sock`, `glove`, `helmet`, `socks` stripes) and the crests stay [club-crest.js](../../client/game/js/panels/club-crest.js) and [cphl-crests.js](../../client/shared/cphl-crests.js). What's new is painting it onto the figure as the ballpark does: a kit atlas cell per man (`kitCloth` in gl/figure-hd.js, made general rather than copied), with the crest centred on the chest (about 30 to 35 cm wide), the surname on a nameplate across the back of the shoulders, the number centred under it (about 25 cm tall) and on each upper arm (about 10 cm), stripes round the hem and the elbows, and the same stripe pattern on the socks. The rules the kit keeps:

- dark at home, white away; the pants and gloves are the only pieces a club's two sets share;
- the helmet matches the jersey's main colour, the pants are the club's dark colour for both sets;
- the sock's stripes repeat the jersey's;
- a captain's C or an alternate's A, about 9 cm, above the crest on the wearer's left chest, if the league names captains (open question 5).

### 5. Goalies, officials, medics and crew

- **Goalie.** Pads 28 cm wide, flat-faced with the knee stack, rising above the knee no more than 45% of the way to the pelvis. A blocker of 20.5 by 38.5 cm, a catcher of at most 114.5 cm round, a chest and arm protector whose caps stand at most 4 cm past the shoulder, slimmer pants, a goalie-cut jersey that may not web under the arms, low cowling-less skates on a longer flatter steel, and a stick with a paddle up to 66 cm. The mask is a moulded shell with a cage and a backplate on straps and a throat guard hanging under it; it's the goalie's own art, not the club's colours. His silhouette is wide boxy legs flat to the shooter, a slab of a chest, and two very different hands.
- **Officials.** The striped jersey, black pants to the skate over their shin guards, a helmet, and the referee's orange armbands.
- **Medics and the ice crew** keep their trousers to the skate and wear no pads.

### 6. Fights and injuries

Everything the rink already shows, on the figure:

- **Gloves off:** the gloves drop and the sculpted hands close into fists.
- **Helmet off:** the shell goes and the hair is flattened with sweat.
- **The jersey pulled:** 3f.
- **Blood** on the face, the jersey and the ice.
- **A lost limb.** The figure has no way to lose one yet. New in figure.js: a limb cut at a bone, its faces dropped past the cut and a stump capped there (the meat and the bone, as arena-mesh draws now), and the cut limb drawn as its own piece of the same figure, flying as `makeLimb` throws it.

## Cost

About twenty people are on the ice at once: the skaters, two goalies and the officials. The figure's `hd` level is about 22,000 triangles and its `lite` about 9,000, against about 3,300 for today's near skater and a frame budget of 60,000 in the arena smoke. So the level is picked by how tall a man stands on the screen (`hdPx`, as Deadball's is): `hd` only in a fight close-up or a replay, `lite` on the near side, and the coarse `crowd` level, clothes and pads included, at the broadcast's wide shot. The arena smoke's budget is re-set against those levels with the reasons in the manifest. The springs are six a man, about 120 a frame on the CPU, which is nothing. The figure's shader is already linked in the arena for Ken and the fans, so it costs no extra link.

**Built (phase 2), off.** The gear in [figure-kits.js](../../client/game/js/panels/figure-kits.js)'s `rink` kit and the kit atlas in [rink/figure-kit.js](../../client/game/js/panels/rink/figure-kit.js), with the helmet refitted close to the skull, and the face roll at 85% visor, 10% bare and 5% cage, still one draw. Then the arms and the stick, against David's references (a photo of a pro carrying the puck, and his 3-D player from it on the Modelshop's Reference page, which the Rink Lab now stands beside the man with **reference**, **turn**, **mirror** and **over him**):

- **The figure's own arms.** A stick arm is solved on the figure's full-length arm, not the rig's: the rig's arms are its old body's, shorter, and held to them the figure's folded up and kept the stick against his belly. Each hand on the stick picks its own elbow (`stickElbow`): the one that turns the forearm least, inside what a shoulder can roll (`ELBOW_TUNE.roll`), behind the hand, tucked at his side, clear of his sweater (`armClip`), near last frame's. The chest turns partway toward the hands (`CHEST_TURN`), and a shoulder comes forward to reach.
- **The figure's stick.** The play reads only the blade, so the figure's stick keeps the rig's heel and length and swings the butt round it (`figureStick`): the top hand to the front of its hip (`STICK_HOLD`), the bottom hand down the shaft to where its arm is nearly straight, and the shaft steered clear of his thighs and shins (`STICK_LEGS`). The rig's blade is close in, about 2.8 ft ahead of his pelvis, so the stick can't lie flatter than the rig's 57 degrees: a top hand out in front of him stood it up at 72. On a stick that steep anyway the top hand holds it thumb up (`STICK_TURN`). The arena draws this stick round a kitted figure.
- **The wrists.** Both thumbs go down the shaft toward the blade, and the hand turns round the shaft to line up with its forearm, so the wrist bends only along the shaft. The top hand holds the shaft diagonally across the palm and the bottom hand square across the fingers (`GRIP_TILT`, `GRIP_TILT_LOW`), and the grip shifts in the hand frame by frame (`GRIP_SHIFT`) to keep the wrist straight. With the back of the hand toward the elbow, as it was, every frame bent the wrist back about 20 degrees and 40 to the side.
- **The stick itself** is [gl/arena-stick.js](../../client/game/js/panels/gl/arena-stick.js), a pure function of the butt, the heel `J[19]` and the toe `J[20]`, drawn round a kitted figure in the arena and in the Rink Lab (see below).
- **What's left.** In play, 1 stick arm in 9,000 goes past a comfortable reach. In the actions forced on a man in the gate, about a quarter of the stick arms are far past it, through his sweater or stretched, nearly all in a shot's wind-up or follow-through, where the rig swings the hands where a carry never puts them. The gate holds them to that share (`ACT_SHARE`); the shots need their own arms next.

**Built (phase 2), the stick, off.** Against David's 3-D reference player (the Rink Lab stands it beside the man; **on the blade** turns the camera round the blade, **stick** picks the level and **curve** the curve). The old stick was a round tube, a flat box of a blade and a band of tape. [gl/arena-stick.js](../../client/game/js/panels/gl/arena-stick.js) builds a one-piece composite stick:

- **The shaft** is a rounded rectangle (a superellipse) about 1.1 by 0.75 inches, sized off `STICK_R` so the fist still closes round it, its wide faces parallel to the blade's. It narrows through the last 7 or 8 inches into the hosel, which runs down into the blade's heel.
- **The blade** stands on the heel-to-toe line. Its bottom edge runs along that line from the heel, and its farthest point along it is the toe; the heel rounds up and back into the hosel and the toe is round or square. It's cupped, thicker at the heel than the toe, and its face opens toward the toe. The cupped face is the forehand, so a right shot's blade is a left shot's mirrored (`hand` from `bodyOpts`).
- **Four curves** (`STICK_CURVES`), each a depth, where along the blade the cup is deepest, how open the face is, the toe's shape and the blade's heights: a mid curve (half the league), a mid-heel, a toe curve and a heel curve with a square toe. The numbers are typical ones, not a maker's: no spec sheet could be fetched.
- **His stick** (`stickLook`) comes from his name, so he carries the same one all game: the curve, the shaft's colour, an accent, white, black or grey tape on the blade (heel to toe, or most of the way), a tape knob with a smooth grip or a candy cane, the club's trim and jersey colours as a band under the grip, and sometimes a graphic down the lower shaft.
- **Levels.** Wide (`det` 0, the broadcast's coarse level): a box of a shaft and a blade of a few quads, the tape as colour, about 110 triangles. Near (1): the knob, the grip, the band, the tape's seams spiralling up the forehand face and down the backhand, about 600. Close up (2): the grip's wraps stand proud, the bottom edge of the tape is worn, white tape carries puck marks, a wordmark runs low on the shaft and the comic line is drawn round it, about 1,800. The old stick was about 100 at every level.
- **The arena** builds it in `buildBody` round a figure (`o.figure`, which in a game is always 'kit'); the old body keeps its old stick, which its mitts were made for. A detailed stick is bigger than a kitted figure's skates and gloves were, so it goes round the plain figure too, and the phase 1 gate's "less built round a kitted figure" still compares like with like.
- **Gate.** [arena-smoke.mjs](../../scripts/shapes/arena-smoke.mjs) section 8 builds it for every skater through a stretch of play at each level, each curve and both shots: every float finite, each level inside its budget, the blade's bottom edge from the heel on the heel-to-toe line (off it sideways by no more than the curve's cup), its toe on the toe, nothing of it below the line or past either end, the shaft round the butt-to-heel line, a right shot's blade the mirror of a left shot's, and a kitted figure's body carrying this stick.

## Gates

- **`scripts/shapes/rink-figure-rig.mjs`** (built), the twin of `figure-rig.mjs`, now also holding the stick arms to a man's reach, the wrists straight, the arms out of the sweater and the stick out of his legs: every rig state (skating, each shot, checks, ragdolls, a fight, a goalie's stances) through `rink/figure-rig.js`, every joint and the head landing where the rig put them, no row mirrored, both hands on the stick when he holds it.
- **`figure.mjs`** builds the new cuts, pads and pulled shape at every level, and holds the cloth outside the pads.
- **A cloth spring gate:** under a run of hard turns, stops and hits, each spring stays bounded and no cloth goes inside the layer under it.
- **The rink smokes, 37 and 289, pass unchanged.** The rig isn't touched, so a change there means something leaked into the play.
- **The arena smoke** builds every body each way and holds the new frame budget.

## Phases

0. **The rig, alone.** `rink/figure-rig.js` and its gate, and a lab to see it in: a Modelshop page that runs the rink's sim to a chosen moment (a slapshot, a check into the boards, a fight) and draws one man as the figure.
1. **The figure on the ice.** Every skater in a plain base layer on the rink's rig, ragdolls included, hands on the stick, behind `RINK_FIGURES.on`, the old body as the fallback.
2. **The gear.** Pads, the hockey cuts (the jersey over the pads, the breezers, the socks over the shin guards), skates, gloves, the helmet with its visor or cage, the stick's tape, and the kit atlas.
3. **The cloth.** Springs, the new flex channels, the hem lifting, stiffness per layer, and the paint.
4. **Everyone else on the ice.** Goalies, officials, medics and the crew.
5. **Fights and injuries.** Gloves and helmet off, the pulled jersey, blood, lost limbs.
6. **On by default** once a whole game has been watched. The 2-D painter stays as the fallback.

## Open questions

1. **Captains.** Nothing in the rink names a captain or alternates, so the C and A need the league to have them first.
2. **Neck guards.** Mandatory for new NHL players from 2026-27 and everybody in the AHL and IIHF. This plan gives one to most skaters.
