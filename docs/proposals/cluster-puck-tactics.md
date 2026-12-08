# Clusterpuck tactics: real hockey for the skater AI

Status: research, nothing built. It sits beside [cluster-puck-ai.md](cluster-puck-ai.md), which covers the server's decision layer. This doc is about what the skaters in `client/game/js/panels/rink/sim.js` do between the director's beats.

The figures come from widely cited hockey analytics and coaching sources (listed at the end). They were collected from memory of those sources, not from pages read for this doc, so check a number against its source before tuning to it exactly. Use them as ranges.

## What the AI does wrong today, and why

| Symptom | Cause in `sim.js` |
|---|---|
| Swarms on a loose puck | Anyone within 10 ft chases, as well as the `fore` man (:1446) |
| Men criss-cross and swap jobs | Roles are re-sorted by distance every 0.2 s with no hysteresis (:1141-1145); the C is hardcoded to slot 1 in places (:1175, :1198) and can also win `support` |
| A D leaves his post to forecheck | `fore` is the nearest of all five, D included (:1378); with strongD also stepping into the corner, two men go to the puck |
| Passes into coverage | The best-scoring pass is always played, even with a badly negative score; `rand*4` is as big as the bonuses; `open` caps at 20 ft and ignores where the receiver faces (:1649-1655) |
| Never shoots in open play | `ambient` has no shoot option; every shot is a director beat (director.js:1333) |
| Cycles into traffic | The cycle is a clock, `ph = (t*0.18+seed*0.1)%1` (:1440), not a read of pressure |
| Weak side unmarked in the neutral zone | Neutral-zone defence is zonal except one backchecker (:1244, :1250) |
| One side slightly favoured | Side `a` always runs first (:1371); 52.7% possession was measured |
| Same five all night | No line changes (:1393) |

## The shape to build: four layers

This is the standard backbone in RoboCup (the STP framework) and commercial sports games. Pure learned positioning learns puck-chasing first.

1. **Roles** from the puck and possession, with commitment.
2. **An anchor per role** from a table: zone × possession × system.
3. **Steering** around the anchor: spacing, lanes, marking.
4. **The carrier's choice** scored by shot value and pass safety, under a few hard rules.

Difficulty and club style are dials on this: reaction time, scoring noise, and how often a hard rule is broken.

### 1. Roles

- Forwards: **F1** goes to the puck, **F2** supports 3 to 5 m off it and reads the second puck, **F3** is high, above the puck and between it and his own net.
- D: **D1** on the puck side, **D2** middle or weak side. They never go to the same corner.
- Reassign only when possession changes or a role's cost is clearly worse, and hold a role for at least ~0.5 s. Use a small cost matrix (distance, plus being on the right side of the puck), solved greedily; five men don't need the Hungarian algorithm.
- Only F1 chases a loose puck, and F2 if it's inside his support distance. Delete the "anyone within 10 ft" chase, or keep it as a low-skill dial.
- A D is never F1 outside his own zone.
- **Hard rule:** in the offensive zone at least one forward is above the puck at all times.

### 2. Anchors by zone

**Breakout (own zone, our puck)**
- D1 retrieves; D2 goes to the far post, then is the D-to-D or reverse option.
- Strong-side winger on the half-boards at the hash marks, back to the boards. Centre swings low through the middle, 3 to 5 m from him. Weak-side winger wide and high, the stretch option.
- Pick the play by the forechecker's time to arrive: over 2 s, the D wheels the net or goes up; 1 to 2 s, up the wall or D-to-D; under 1 s, rim it hard or reverse behind the net.
- Never a pass across the slot in your own zone unless no opponent is within ~10 m of the lane.

**Neutral zone, our puck**
- Wingers wide, centre in the middle lane 5 to 10 m back.
- If three or more defenders are set at their line, regroup: back to a D, forwards curl and hit the red line at speed.

**Entry**
- Carry-ins produce about twice the shot attempts of dump-ins (Tulsky et al., 2013).
- Carry or pass in when the defender's gap is over ~3 m and the carrier has speed, or on an odd-man rush. Otherwise dump: chip to a corner when F2 is within ~5 m to win the race, or hard around away from the goalie when changing or outnumbered. Never dump with nobody to retrieve it.
- A turnover at the blue line gives an odd-man rush back; score it as the worst outcome.

**Offensive zone, our puck**
- Cycle: the low carrier protects and leaves it on the wall for the next forward curling down; F3 high. Replace the clock at :1440 with a trigger: cycle when pressed, look to the slot or point once a defender has been pulled low.
- One forward at the top of the crease to screen and take rebounds.
- Point D hold the line and shoot low for tips.
- Power play: umbrella (3 high, 2 low) or 1-3-1 (point, two half-walls with the shooters on their off wings, bumper in the slot, net-front). Move the box sideways until a one-timer or a pass to the bumper or back door opens.

**Defending: forechecks** (these are the `SYSTEMS` at :1131)
- **1-2-2**, the safe default: F1 angles the carrier to one side, F2 and F3 wide at the tops of the circles to take away the up-pass, D at the line.
- **2-1-2**, aggressive: F1 on the carrier, F2 on the D-to-D or reverse, F3 high slot. Gives up stretch passes.
- **Left-wing lock**: two forecheckers, the left winger drops flat with the D. Kills the stretch.
- **1-3-1 trap**: F1 steers to the boards, three across near the red line, one deep. For holding a lead.
- F1 comes in on a curve from the inside, taking the middle and the backhand. Never straight at the carrier, who just reverses.

**Defending: the neutral zone and the rush**
- The D's gap is one to two sticks (~2 to 4 m) at the blue line, matching the carrier's speed and tightening as he slows. The D turns to skate backward when the attacker is ~6 to 8 m out, not flat-footed at the line.
- Inside-out: between the puck and the middle of the net, pushing the carrier outside the dots. Stick first, body only on the boards.
- On a turnover: the nearest forward pressures for ~5 s, the others skate back hard to the middle and pick up trailers, not the puck. This fixes the unmarked weak side.

**Defending: own zone**
- D1 takes the puck in the corner, D2 the net-front, C supports low, wingers cover the points and passing lanes. This matches today's own-zone spots (:1183-1208) apart from the role confusion.
- When the puck goes below the goal line or into the slot, all five collapse into the home plate.
- Priority: the slot man, then lanes into the slot, then the carrier on the outside. Let perimeter shots go.
- Net-front: stand to the attacker's side, not in the goalie's eyes; tie up his stick after the shot.
- PK: a box (2 high, 2 low), or a diamond against a 1-3-1. Pressure on a bobble or a pass along the boards; clear whenever you win it.

**When a D pinches** (replaces the per-carrier roll at :1217). All of these:
1. The puck is on his side near the boards and he gets there first or level.
2. F3 is high to cover his line.
3. His partner is in the middle.
4. Not more opposing forwards above the puck than our men back.

### 3. Steering

Around the anchor: keep teammates 5 to 8 m apart, slide toward the spot where the carrier's lane is open, and mark the nearest dangerous attacker when defending. The existing lane-clearing (:1483) and onside pull (:1497) stay.

### 4. The carrier's choice

Give each option a value and play the best, and **hold the puck if none beats holding**. That alone stops passes into coverage.

- **Pass**: completion chance × value of where it arrives. Completion from the lane margin plus whether the receiver is facing the play and moving. Value from the shot grid below, or a cheap zone value outside the offensive zone (like expected threat in football).
- **Shoot**: shot value now, against a pass's value × completion. Shoot at once from the slot with a lane open; waiting more than ~0.5 s lets the goalie set. Mark a point shot down if a blocker is in the lane, since a block becomes a rush the other way.
- Keep noise small next to the bonuses; today's `rand*4` swamps them.

Shot value by place (5v5; about 8 to 9% of shots on goal score overall):

| Where | Roughly |
|---|---|
| Inner slot, between the posts and the dots | 15 to 25% |
| Outer and high slot | 8 to 10% |
| Point | 2 to 4% |
| Bad angle, below the dots on the boards | 1 to 3% |
| Rebound within 2 to 3 s | 20 to 30% |

Multipliers: a rush shot (within ~4 s of entry) is 1.5 to 2× the same spot off the cycle; screens and tips push it up; a shot right after a pass across the "royal road" (the line from the net through the middle of the slot) is far more dangerous, ~25 to 30% against ~3 to 5% without.

Because shots are decided by the server's dice, open-play shots can't simply be added. Two ways in:
- The director keeps the dice but the beat starts from where play actually is: the sim offers its best shot moment and the director spends a rolled shot there.
- Or the sim takes low-value shots on its own (the point shot for a tip, the bad-angle shot) that the goalie always saves, so the carrier looks like he shoots, and the dice stay in charge of goals.

The second is cheap and matches real play, where most shots are saved.

## Odd-man rushes

- **2-on-1 attacking:** the carrier drives wide at the dots, his partner on the far lane slightly behind with his stick down. Shoot if the D takes the pass away, pass if the D or goalie commits to the shooter. The late pass across the crease is the best play.
- **2-on-1 defending:** the D stays in the middle with his stick in the lane and lets the shooter have it from outside; the goalie takes the shooter. Don't go down early.
- **3-on-2:** the D take the two lanes nearest the puck; the backchecking forward takes the trailer.

## Goalie (`stepGoalie`, :1007)

- On the line from the puck to the middle of the net, square to the puck.
- Top of the crease against shots from distance, deeper against plays close in or a pass threat, backing in as the puck comes closer.
- Butterfly for low shots and screens; stand to read long unscreened shots and passes.
- Puck below the goal line or at a bad angle: seal the post (one pad down against it, or standing), and leave it the moment the puck comes out front. This replaces the ±1.2 rad clamp.
- Shuffle short, T-push long; a butterfly slide across on a cross-crease pass is the slowest move, which is why that pass is dangerous.
- With the puck, play it to a D only when no forechecker is within ~5 m; otherwise rim it to the winger or cover it. Today he always goes to the nearest D (:1365).

## Line changes

Shifts run 40 to 50 s. Change when the puck is deep in their end or after a dump-in, never with the puck coming toward your zone; D and forwards change at different times. Tired men get slower and slower to react, so a tired line is a real risk.

## The mistakes coaches correct, as difficulty dials

Puck chasing; both D pinching; everyone below the puck; a blind pass through your own slot; point shots into shin pads when a better option is open; watching the puck and losing the back-door man; flat feet on a rush; long shifts; one deke too many at the blue line. A weak club, or a tired line, breaks these rules more often; a good one almost never.

## Order of work

1. Roles with hysteresis, F1-only chasing, a D never F1 out of his zone, one forward above the puck. Biggest change for the least code.
2. The carrier's "hold if nothing beats holding", less noise, receiver facing in the pass score, the own-slot ban.
3. Pinch rule, gap by speed, backcheck to the middle after a turnover.
4. The cycle and the breakout read pressure instead of a clock.
5. Goalie post seal and depth.
6. Low-value open-play shots; then the director spending rolled shots at the sim's moments.
7. Line changes; the PP and PK formations.
8. Run both sides in a random order each tick to remove the side `a` bias.

## Sources

- Tulsky, Detweiler, Spencer and Sznajder, "Using Zone Entry Data to Separate Offensive, Neutral, and Defensive Zone Performance", MIT Sloan 2013
- Evolving-Hockey, MoneyPuck and HockeyViz expected-goals models and shot maps
- Hockey-Graphs analytics articles on xG and zone entries
- Steve Valiquette, Clear Sight Analytics: the royal road
- USA Hockey and Hockey Canada coaching material (breakouts, forechecks, positioning)
- Browning, Bruce, Bowling and Veloso, "STP: Skills, Tactics and Plays for Multi-Robot Control in Adversarial Environments", 2005
- Fernández and Bornn, "Wide Open Spaces", MIT Sloan 2018; Spearman, "Beyond Expected Goals", 2018; Karun Singh, "Expected Threat"
- Liu and Schulte, "Deep Reinforcement Learning in Ice Hockey for Context-Aware Player Evaluation", IJCAI 2018; Routley and Schulte, "A Markov Game Model for Valuing Player Actions in Ice Hockey", UAI 2015
- Kurach et al., "Google Research Football", 2019
