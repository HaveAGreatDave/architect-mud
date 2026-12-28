// A LOCKED DOORWAY'S LINES, for every view of a room (docs/proposals/room-hololock.md). The server says how each
// doorway's lock stands for you (`room_view.locks`, `room_locks`: { to, dir, locked, open, pass, staff, hack, yours,
// lock, shop, annex, glass }); this says what you can do about it. Pure: the Room Stage's hologram
// (panels/room-lock.js) and GLASS's card inside a building (panels/oneworld-card.js) both read it, so they can't
// offer different things at one door. Each line is a typed verb the server answers; nothing here opens a door.

// the door's name on the card
export const DOOR_WORD = { north: 'North', south: 'South', east: 'East', west: 'West', up: 'Upper', down: 'Lower', in: 'Inner', out: 'Outer' };
export const doorName = (k) => `${DOOR_WORD[k.dir] || k.dir} door`;

// THE STAIRS DOOR (`flags.room.stairwell`, room-layout.js): one door for every way up and down it leads to, so its card
// has a line for each, the ways up first. A way with a lock on it (`stairs` on the lock) that's locked offers the lock's
// own lines instead until it gives. With two ways behind the one door, the lock's lines say which they work.
export const stairAct = (o) => ({ verb: 'stairs', label: `${o.dir === 'up' ? 'Up' : 'Down'}${o.name ? ': ' + o.name : ''}`, cmd: o.dir, dir: o.dir, to: o.to });
export function stairActs(ways, locks = []) {
  return (ways || []).flatMap((o) => {
    const k = (locks || []).find((q) => q.stairs && q.to === o.to);
    if (!k) return [stairAct(o)];
    return lockActs({ ...k, name: o.name }).map((a) => (a.verb === 'stairs' || ways.length < 2 ? a : { ...a, label: `${a.label} (${o.dir})` }));
  });
}

// What a door offers you.
//   standing open: Close.
//   shut and unlocked: Open, and Lock where it has a lock.
//   locked, and the lock knows you: Open, which unlocks it and then opens it (`then`).
//   locked otherwise: Unlock, and Hack where the lock can be hacked.
// ⚠ A DOOR IS SHUT UNTIL SOMEBODY OPENS IT. Nothing here opens one because you walked up to it: each of these is
// a verb sent to the server, and the leaves follow the door's own `open` when it comes back.
export function lockActs(k) {
  // a doorway a ticket opens (plugins/stands): it sells you one, and there's nothing to work once you have it
  if (k.owner && k.door && String(k.door).startsWith('ticket:')) return k.pass || !k.ticket?.live ? [] : [{ verb: 'buy', label: `Buy a ticket ₵${k.ticket.price}`, cmd: k.ticket.cmd }];
  const d = `door ${k.dir}`;
  if (k.stairs && !k.locked) return [stairAct(k), ...(k.lock !== false && k.yours ? [{ verb: 'lock', label: 'Lock', cmd: `lock ${d}` }] : [])];
  if (k.stairs) return [{ verb: 'unlock', label: 'Unlock', cmd: `unlock ${d}` }, ...(k.hack && !k.yours && !k.pass ? [{ verb: 'hack', label: 'Hack', cmd: `hack ${d}` }] : [])];
  if (k.open) return [{ verb: 'close', label: 'Close', cmd: `close ${d}` }];
  // a street door's lock that lets you out: Open parts the leaves and leaves it locked, as F does, and Unlock is its own line
  if (k.glass && k.locked && k.pass) return [{ verb: 'open', label: 'Open', cmd: `open ${d}` }, ...(k.yours ? [{ verb: 'unlock', label: 'Unlock', cmd: `unlock ${d}` }] : [])];
  if (!k.locked) return [{ verb: 'open', label: 'Open', cmd: `open ${d}` }, ...(k.lock !== false ? [{ verb: 'lock', label: 'Lock', cmd: `lock ${d}` }] : [])];
  // staff at a lock that doesn't know them: the unlock is an override, and the card plays it as one
  if (k.staff) return [{ verb: 'unlock', label: 'Unlock', cmd: `unlock ${d}`, then: `open ${d}` }];
  if (k.pass) return [{ verb: 'unlock', label: 'Unlock', cmd: `unlock ${d}`, then: `open ${d}` }];
  return [{ verb: 'unlock', label: 'Unlock', cmd: `unlock ${d}` }, ...(k.hack && !k.yours ? [{ verb: 'hack', label: 'Hack', cmd: `hack ${d}` }] : [])];
}

// Whether walking into the doorway gets you through: a door standing open does, and a shut one that'll let you (`pass`:
// the step opens it, as in the room text); any other shut door doesn't, and a bathroom's never opens for a step. The
// Stage's `enter` (panels/room-lock.js) says the same, with its leaves.
// ⚠ FROM INSIDE A BATHROOM, WALKING OUT OPENS IT (`inside`): only from outside does a shut one hold you, for privacy.
// Held from inside too, you were shut in the Hostel Takeover's bathroom with no way out but the card (2026-12-10).
// `glass` is a building's street door: the street view draws its leaves and holds you at them (freelook-view.js
// owStreetDoorUp), so nothing is stopped here.
export const lockLetsThrough = (k) => !k || !!k.glass || !!k.open || (!!k.pass && (!k.annex || !!k.inside));
