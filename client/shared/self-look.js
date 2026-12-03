// HOW YOU LOOK TO YOURSELF: the seam for drawing your own body differently in one place.
//
// On foot in GLASS your body is drawn from the neck down in first person (freelook-view.js fpSelf), and whole in the
// view from behind you (V) and in the Pack. Normally that's the figure you're dressed as. A zone can ask for another
// look, a "self look", by name: the In Between draws you as an outline of light before you've made a character
// (docs/proposals/the-inbetween.md). This file only routes the name to whoever draws it; it draws nothing itself.
//
//   setZoneSelfLook(zone, name)   the zone wants `name` (null clears it)
//   registerSelfLook(name, skin)  `skin` is { draw(env) }: called in place of the ordinary figure with
//                                 { gl, self, cam, now, firstPerson } and returning true when it drew you.
//                                 Return false (or register nothing) and the ordinary figure is drawn.
//   selfLookFor(zone)             the name for that zone, or null
//   selfSkin(name)                the registered skin, or null
//
// An unregistered name falls back to the ordinary figure, so a zone can name its look before its shader lands.
const ZONE = new Map();
const SKINS = new Map();

export function setZoneSelfLook(zone, name) {
  if (!zone) return;
  if (name) ZONE.set(String(zone), String(name)); else ZONE.delete(String(zone));
}
export function selfLookFor(zone) { return (zone && ZONE.get(String(zone))) || null; }
export function registerSelfLook(name, skin) {
  if (!name) return;
  if (skin) SKINS.set(String(name), skin); else SKINS.delete(String(name));
}
export function selfSkin(name) { return (name && SKINS.get(String(name))) || null; }

// A LOOK THAT ENDS (the In Between's outline ends when MORPHEX makes you flesh): a room names the message type that ends
// its look (`flags.room.self_look_until`), and once that message has come the look is over for this page.
//   endSelfLookOn(name, type)  `name` ends when a message of `type` comes
//   selfLookMessage(type)      the client had a message of `type` (dispatch.js)
//   selfLookEnded(name)        whether it's over
const ENDS = new Map(), ENDED = new Set();
export function endSelfLookOn(name, type) { if (name && type) ENDS.set(String(name), String(type)); }
export function selfLookMessage(type) { for (const [n, t] of ENDS) if (t === type) ENDED.add(n); if (type && !SEEN.has(String(type))) SEEN.set(String(type), Date.now()); }
// and when a message of `type` first came on this page (Date.now() ms), or null: what a room's shut door waits for
// (`flags.room.door_until`, the In Between's way north, room-interiors.js)
const SEEN = new Map();
export function messageSeenAt(type) { return (type && SEEN.get(String(type))) ?? null; }
export function selfLookEnded(name) { return !!name && ENDED.has(String(name)); }

// A ROOM SEALED BEHIND YOU (the In Between and the rooms after it, gl/interiors.js voidPrep): once the doorway you came
// through has shut behind you, the room on the far side of it isn't drawn again on this page (glass/interiors-near.js)
const SEALED = new Set();
export function sealRoom(key) { if (key) SEALED.add(String(key)); }
export function roomSealed(key) { return !!key && SEALED.has(String(key)); }

// A DIFFERENT CHARACTER ON THIS PAGE (log out, then in as a new guest in the same tab): everything above is the last
// character's progress, so it's forgotten, or a fresh guest is shown rooms it hasn't been let into (dispatch.js auth_success)
export function resetSelfLooks() {
  ENDED.clear(); SEEN.clear(); SEALED.clear();
  if (typeof window !== 'undefined') { try { window.dispatchEvent(new Event('self:reset')); } catch { /* no events here */ } }
}
