# approach

People come up to you.

Status: built.

## When

- **Out in public.** When you arrive in a room, somebody there who knows you may come over: 12% for someone who knows you, 35% for a friend (`familiar`), 60% for someone close. Never in a shop (a vendor in the room, or `flags.shop`/`storefront` on the zone), never somebody asleep, at work, on duty (guards, police), afraid or angry, a robot, an animal or a consort. Once per person per half hour.
- **In their home.** Walk into a room that is somebody's `home_zone`, and a dwelling (`isDwellingZone`: most of the cast has a shop counter or a duty desk as theirs, and that's a post), while they're there and awake, and it isn't yours, and they want to know what you're doing. The one who knows you best speaks. A friend is surprised and lets you in; a stranger is frightened and tells you to get out. Asked again after three minutes if you're still there. A forced door (`breakin.attempt`) is plugins/burglary's alarm instead, for ten minutes.
- At most one approach of either kind every two minutes, never while you're already talking to someone, and only if you're both still there a second or two later.

`flags.approach: false` on an NPC keeps them out of it.

## What happens

They say it out loud to the room, and your dialogue panel opens on their line as a conversation under the id `approach:<npcId>` (`dialogue.synthetic`). It has:

- answers to click. In public these are said as words through parley ("Not bad. How are you?"), so they get parley's answers. In their home each has its own consequence (`lines.js` `HOME_REPLIES`): "Sorry, wrong door" and "Just looking around" get a stranger to throw you out, with warmth lost; "It's me. I came to see you" gets a friend to sit you down.
- **Talk properly.**, which opens their ordinary dialogue tree (not offered to a stranger in their home).
- goodbye.
- the parley box. What you type there is read as the answer to their question (parley's `setAsked` with the `approach_public` or `approach_home` topic in `parley/talk/approach.js`).

In the log display mode the opener is a line in the log and you answer with `say`.

## Read tier

No queries, no ticks. `zone.entered` fires on every move; the miss path is a cooldown read and a filter over the room's cached NPCs. Cooldowns and open conversations are RAM only.

## Not yet

- Somebody who walks into the room you're already in doesn't come over; only your arrival is noticed.
- Lingering in a stranger's home after being told to leave has no consequence beyond warmth and their mood.
