// plugins/yacht/house.js: open house, and who may be where while she's open.
//
// Three sorts of people come up her gangway. HERS are the owner, whoever's on the list and whoever has the con, and go
// anywhere the doors let them. A VISITOR came aboard while she was open to anybody, and has the deck and the rooms flagged
// `open_house` and no others. A STRANGER is anybody else, and stops at the gangway.
//
// ⚠ A VISITOR IS NEVER ERASED FOR BEING ABOARD. The smite (index.js) is for somebody who was never let on. A visitor she's
// shut on is given GRACE_MS and put down on the pier, and at sea they stay aboard till she's alongside again, since the
// other way off is the water.
//
// RAM only, but for whether she's open, which index.js keeps in a world flag. It knows no zones by name and sends nothing.
export const GRACE_MS = 2 * 60_000;

const inside = (z) => !!z?.flags?.yacht && !z.flags.vessel;
const open_ = (z) => !!z?.flags?.vessel || !!z?.flags?.open_house;

export function createHouse({ now = () => Date.now() } = {}) {
  let open = false;
  const visitors = new Map();   // player id -> when they're put ashore, 0 while nobody's asked them to go
  return {
    get open() { return open; },
    set(v) { open = !!v; if (open) for (const id of visitors.keys()) visitors.set(id, 0); },
    has: (id) => visitors.has(id),
    add(id) { if (!visitors.has(id)) visitors.set(id, 0); },
    drop: (id) => visitors.delete(id),
    ids: () => [...visitors.keys()],
    // What stops somebody going `from` one place `to` another: null, 'gangway' or 'private'. `hers` is that they're no visitor.
    bars(id, hers, from, to) {
      if (hers || !to?.flags?.yacht) return null;
      if (inside(from)) return open_(to) || !open_(from) ? null : 'private';   // (somebody left in a private room can find their way out of it)
      return (open && open_(to)) || (visitors.has(id) && to.flags.vessel) ? null : 'gangway';
    },
    // Somebody who isn't hers has turned up in one of her rooms: 'visitor', 'lost' (a visitor where they shouldn't be) or 'stranger'
    arrived(id, z) {
      if (open_(z) && (open || visitors.has(id))) { this.add(id); return 'visitor'; }
      return visitors.has(id) ? 'lost' : 'stranger';
    },
    // She's shut: who's just been told to go, and whose time is up. Nobody goes anywhere unless there's a pier to go to.
    tick(alongside) {
      const told = [], off = [], t = now();
      if (open) return { told, off };
      for (const [id, due] of visitors) {
        if (!alongside) { if (due) visitors.set(id, 0); }
        else if (!due) { visitors.set(id, t + GRACE_MS); told.push(id); }
        else if (t >= due) off.push(id);
      }
      return { told, off };
    },
  };
}
