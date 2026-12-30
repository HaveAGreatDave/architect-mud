# Jumping out, parachutes, and getting on and off

**Status: as built (2026-12-28).** Three things: H gets you in and out of every vehicle, whatever it's doing; `bail` in the air puts you outside the craft, falling, with a parachute to open; and getting on or off a hover bike or a hover car on the street plays as a move you watch.

## One key, H

H is the way in and the way out of every vehicle: a hover bike, a hover car, an aircraft, a truck, a racer, a boat and the Echelon's helm (`foot.ride`, `flight.out`, `truck.out`, `boat.out` and `pod.out` in `client/shared/keybinds.js`). F still uses what you face.

| Where you are | H |
|---|---|
| On foot by something you can get into | gets in |
| Stopped | gets you out, the ordinary way |
| Moving on the ground or the water | one press, and you're out at that speed |
| In the air | held for 0.7 s, and you're out at that height |

A craft counts as in the air as soon as it's off the ground, so a hover bike moving low along a street needs the hold too. One standing still on its cushion counts as stopped: one press sets it down and gets you off.

Getting in reaches 5 m, over a tile's edge as well, for every vehicle (`inReach`, `stepAcross` in `server/engine/vehicle-access.js`). A truck or a racer left on a street starts from where it stopped, not the middle of the tile. Letting go early does nothing. A tap says to hold it, and a pill over the dash fills while you do.

- **The seat** is `createSeatExit` in `panels/seat-exit.js`, the same in every one: it knows a press from a hold and nothing else. The seat sends its position and then `bail`, so the fall starts where the picture is.
- **The server decides.** `bail` (or `eject`) asks the vehicle how you'd leave it. Each plugin says so with `registerVehicleExit` in `server/engine/vehicle-access.js`: stopped, moving or flying, how fast, and what letting go does to it. `getOut` in `plugins/flight/skydive.js` does the rest, so a new vehicle needs that one call and no fall of its own.
- H with nobody driving anything is `bail quiet`, which does nothing, and which in the air only tells you to hold it. A held one is `bail held`.
- Typed, `bail` works everywhere at once, in the air too: nobody types it by accident.

## Out of something moving

You go off the door sill with its speed and land like any other fall, by the same physics. Nothing is set by hand, so these are what it works out at:

| Speed | On the road | In the water |
|---|---|---|
| 30 mph | you roll and get up | nothing |
| 45 | hard, about an eighth of your health | nothing |
| 60 | a broken leg, and nearly a third | hard |
| 100 | a broken leg, and nearly all of it | a broken leg, and a third |
| 120 | dead | a broken leg, and over half |

**It goes on without you** (`server/engine/vehicle-runon.js`): straight on the way it was pointed, slowing, until it stops or runs into something, which costs it some condition and never the last of it. Where it stops is worked out as you let go and written to its row at once, so a restart halfway leaves it where it was going to be. The run is only for the eye: a contact with a `rate`, which the page carries on between pushes. Once it's stopped you're told where, and it's on the parked index, locked, to get back into.

A hover craft left under 6 m up over a street does the same. Higher than that, and any other aircraft in the air, it flies on empty and comes down.

- Somebody in the passenger seat can get out at speed too, and the truck keeps going. If the driver jumps, the passenger goes with the truck and takes what it hits.
- On the void highway there's no street to fall on to, so the landing is told rather than seen.

## Jumping out in the air

Hold H in a cockpit in the air (or the BAIL OUT button, or type `bail` or `eject`). You leave with the craft's height, speed and heading.

| Key | Falling | Under the parachute |
|---|---|---|
| W | tip forward and track across the ground | front risers: faster and steeper |
| S | spread out, slower | half brakes |
| A, D | turn | pull that toggle: turn, and lose height doing it |
| Shift | head down | |
| Space | open the parachute | flare, both brakes down |
| V | your own eyes | your own eyes |

They're in the Skydiving group of the key settings (`client/shared/keybinds.js`, `sky.*`). A drag looks round you, and a touch screen gets a pad.

**Where the parachute comes from.** The seat of an aeroplane or a helicopter has one packed in it. A hover bike or a hover car hasn't, so you need an item with the `parachute` tag. Rusty O'Toole sells one (`item_parachute`).

**With no 3-D view** the server flies the fall and says how high you are. `pull` opens the parachute, `north` and the rest steer it, `look` says what's under you, and it flares for you, a bit late.

## The physics

`client/shared/skydive.js`, in metres, kilograms and seconds. The page flies it at the frame rate, the server runs the same file, and `scripts/flight/skydive-smoke.mjs` holds its numbers to the published ones.

- **The body.** Gravity against drag, `0.5 rho V^2 CdA`, in air that thins with height. Nothing sets a terminal velocity; it's where the two meet.
- **The opening.** A canopy fills over a distance, not a time: a constant times its size (Knacke). Opened fast, it fills quickly and hits hard. Off a hovering bike it takes longer. That's why there's a height with no room left for it, and nobody had to write that height down.
- **The wing.** Lift and drag on 21 square metres of canopy, set by your hands. A flare isn't an event: the brakes raise the lift while you still have speed, so the path flattens and the speed is spent. Too high and the speed is gone before the ground arrives. Held too long, the wing stalls. A turn tilts the lift, so it costs height.
- **You under it.** A pendulum on 6.2 m of line, so you swing forward as it opens and out as it turns.

| | Here | Published |
|---|---|---|
| Belly down | 55 m/s | 50 to 58 |
| Head down | 76 m/s | 74 to 92 |
| Tracking, along the ground | 24 m/s | 20 to 36 |
| Height lost opening from full speed | 91 m | 60 to 130 |
| Pull of the opening | 7.4 g | 4 to 12 |
| Under the canopy, hands up | 10.3 m/s along, 3.5 down | 7 to 13, 3 to 5 |
| A good flare | 1.5 m/s down | 0 to 2 |

The pack opens itself at 130 m if you're still falling faster than 35 m/s, as a real one does. After changing a number, run `node scripts/flight/skydive-smoke.mjs`.

**The world isn't to scale up there.** GLASS draws an aircraft's height as a square root and crosses the map many times slower than the airspeed says. `client/shared/skydive-world.js` puts a fall on that map: the aircraft's own curve up high, so you leave the bike from where the bike is, and true size for the last 17 m, where the flare is timed by eye. Distance along the ground is squeezed by the same factor as height, so the glide you see is the glide you fly.

## Landing

What your legs take is the speed down, plus a share of any speed along over 6 m/s that you can't run off. The bands are `landing()` in `skydive.js`.

| Speed your legs take | What happens |
|---|---|
| under 3 m/s | on your feet, or running if you've speed on |
| 3 to 6 | you roll and get up; it starts to hurt at 4.5 |
| 6 to 9 | hard: you're hurt, and so is a leg |
| over 9 | a broken leg |
| 17 and over | dead |

Water takes a third off. A roof is a landing, and you climb down to the street. Lava kills you.

A clean landing under a parachute teaches a little piloting. Then you're on foot where you came down.

## The server's rules

`plugins/flight/skydive.js`.

- **The page flies, the server holds it to what a body can do.** Four reports a second (`skydive at`), each capped by how far anybody could have gone since the last. A landing softer than the fall could have ended in is made as hard as it should have been (`honest`).
- A page that goes quiet for 4 s has its fall flown for it, and takes it back when it returns.
- **You aren't in the room under you.** `current_zone` follows the nearest street, so a crash or a restart leaves you somewhere you can stand, but you're not in its `players` until you land.
- Logging out flies the rest of the fall at once. It can hurt you and never kills you.
- **The craft goes on without you.** It sinks faster and faster and crashes where it comes down, unless somebody else is still aboard. A hover craft left a few feet up over a street settles there and parks.
- RAM only, with one write at the landing. The 1 s tick does nothing with nobody falling.

Everybody else sees you: a diver is a contact with `cls: 'diver'`, drawn as a figure with a canopy over it. It's never a target, a mark on the map or a noise (`flightSimContacts` in `cockpit.js`, `seat-audio.js`).

## The picture

`client/game/js/panels/skydive-view.js` and its sheet `skydive-view.css`. The canopy is `glass/canopy.js`: seven cells, its lines and a small drogue, all worked out from the fall, so other people's are drawn by the same code. Your poses are the `sky*` clips in `actor-rides.js`.

- The three layout buttons every seat has (`seat-ladder.js`) are at the top right, and jumping in big screen keeps you in it. Big screen leaves the height, the warning and the touch pad up, since nothing in the picture says when to pull.
- The cockpit's last frame stays up until the fall has a picture (`coverSeat`), and the fall waits up to 3.5 s for it.
- ⚠ The first paint waits for GLASS Lite's bake, as the cockpit does. Without it, one frame drew every building from its arm and took minutes on a busy machine.

## Getting on and off

H within three metres of a parked hover bike, or four of a car, plays you taking a couple of steps to the near side and swinging on, or in at the door, in about a second and a half. The `embark` goes as you settle, and the cockpit opens on the end of it. GET OFF or GET OUT plays it the other way: the seat's last frame stays up while the street builds behind it, then you're seen getting off, and the camera comes in to your eyes.

- `ride-shot.js` is the shot and nothing else: where you are, which clip, how far the door's open and where the camera is, from the time. `freelook-view.js` (`footMount`, `freelookRideOff`) plays it.
- Into a car he comes round the open end of the door, stands on the outside foot while the near one goes in over the sill, and sits down with his head coming in last. The doorway, the piece of roof that lifts with it and the cabin you see him in are in [hover-cars.md](hover-cars.md#doors-and-the-inside-seen-from-the-street-as-built-2026-12-26). Only the door he uses opens, and each shoe goes about 10 to 14 cm over the sill.
- The clips are `bikeOn.*` and `carIn.*` in `actor-rides.js`. Their origin is the ground under the saddle or the seat with the nose ahead, and getting off is the same clip backwards. `actor-feet.mjs` checks their feet.
- ⚠ The street's last frame is copied before anything of the street's comes down (`coverBoarding`, the first line of `openFlightSim`). Closing the old view unfolds the log, and a copy laid after that went up squashed over the right of the cockpit.
- ⚠ It stays up until the cockpit has its city and the machine under you (`seatDrawn` in `cockpit.js`), or 12 s. A frame with nothing in it is a fast one, so fast frames alone don't say it's ready. `board-cover-smoke.mjs` checks both.
- A vehicle on the street is solid to somebody on foot, parked or moving, whoever's in it (`foot-vehicles.js`). Its shape is its own drawn mesh between your shins and your head, so a new one needs nothing written down, and you walk under a wing. You slide along its side, and one that stops on top of you moves you out. `scripts/client/foot-vehicles.mjs` checks every class, and that you can still reach each one to get in.
- Escape ends it, and so does a walking key once you're nearly off.
- With reduced motion on, you're straight on and straight off.
- A refusal leaves you standing where you were.

A tile's edge doesn't get in the way: `embark <id>` boards a craft within five metres of where you're stood, though she's parked on the next tile over, and puts you on her tile. The seat opens where she stood, to the metre, not in the middle of the tile (`plugins/flight/index.js` `reachZone`, `boardFound`).

**Getting out, stopped.** Stopped in a car, a bike, an aircraft, a truck, a boat or a racer, a prompt comes up over the dash and H gets you out ([one key](#one-key-h)). In a boat at a pontoon you step off; on open water H puts you over the side. Escape still asks first there.

**There's no loading screen on the way out.** The street used to be built again behind its veil. Now it opens on the city the seat was already drawing ([a seat's scene handed to the street](../reference/glass-notes.md#a-seats-scene-handed-to-the-street-2026-12-27)), and the seat's last frame stays up only for the first few paints. The server side is one function for every vehicle, `leaveSeat` in `server/engine/vehicle-access.js`: it closes the seat and opens the street beside the vehicle, facing the way it does. Anywhere with no street to stand on (a depot, a hangar bay, the void corridor), and on a display mode with no 3-D, the seat closes as it always did.

The get-off shot is for hover cars and bikes. Out of anything else you're standing beside it. What you left stays drawn: each plugin hands `noteParked` how it looked (`seen`), and `parkedCraftNear` sends that. A truck, a boat or a racer left standing isn't drawn again after a server restart until somebody has driven it, since where it stood to the metre is RAM only.

**Not covered.** Planes, trucks and boats are boarded from a depot or a hangar, not from the street, so they've no move yet. Getting on with somebody else already aboard, or off with a passenger still in, goes straight there.
