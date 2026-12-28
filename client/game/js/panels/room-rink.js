// ROOM · THE ICE PAST A ROOM'S OPENING. A room that stands at a rink (`flags.room.rink`) is drawn over the rink
// itself: GLASS 2's arena (gameday-rink.js, the same view a seat in the stands mounts) laid under the room's canvas,
// its eye bolted to the room's camera and drawn in the room's own frame, so the room's openings onto the ice
// (`kind: 'open'` panes, and a press box's glass) are holes onto the live game at the room's frame rate. Nothing
// is painted onto a screen: what's past the boards is the game.
//
// The rink is placed in the room by `spec.rink`: { sport, at: [x, y], look, ice }. `at` is the middle of the front
// wall on the floor in the sheet's feet (gameday's frame: x along the sheet, y across, z up), `look` the way you face
// looking at the front wall as a heading in degrees from +y toward +x, and `ice` how far the floor is above the ice,
// metres. A building's rooms all carry the same placement worked out from its plan (scripts/content/gardens-rooms.mjs),
// so the ice through a doorway into the next room is the same ice. A room with no rink of its own next door to one
// (the concourse behind the stands, a trophy room off them) sees the ice through that room's opening: it's placed
// through its neighbour, whose spec the building sends in this room's frame, and it draws the ice only while that
// doorway is in front of you.
//
// ⚠ THE ROOMS ARE CUT OUT OF THE ARENA (gl/arena.js api.cut). The arena has a bowl of seats right round the sheet,
// and a room stands where some of them would be: they'd be in front of its own opening. The room's box, and every
// room one doorway off it, is handed over as the cut; the room's own walls hide the rest.
// ⚠ IT RENDERS IN THE ROOM'S FRAME (`opts.manual`, `tick`), after the room's camera is set. Its own loop drew the ice a
// frame late, and a turning head swam over the boards.
//
// It decides nothing. Like a seat in the stands it's a receiver: the server tunes you to the game's channel while
// you're in the room (`rink` on `room_view`, plugins/stands), and the ice is the broadcast's game, as loud as it is
// near you. With no channel (the Room Lab) it's the ice between plays, nobody's game on it.
// ⚠ A BALLPARK IS THE SAME THING PAST THE SAME OPENING (`sport: 'baseball'`, gameday-grandstand.js), placed in the same
// words: `at` is in feet from home plate, x toward first and y to centre field, so a plan drawn with centre field up
// reads the same way round as the field does. Deadball's own frame runs x toward third, so everything handed to its
// view is turned over here (`FIELD`), its lens is its height where the rink's is its width, and its rooms are cut as
// boxes standing at any angle. Its weather and its roof come with the channel and in setRoomSky and setRoomRoof.
// ⚠ NOTHING HERE NAMES A BUILDING.
import { addTvView } from './tv.js';
import { wantClubs } from './club-crest.js';
import { sendRaw } from '../net.js';
import { loadCss } from '../../../shared/dom.js';
import { roomLayout } from '../../../shared/room-layout.js';
import { createStandin } from './rink/standin.js';
import { rinkBox, FIELD, fieldCuts, placementsOf } from './room-rink-place.js';   // where a room stands at it, and what's cut out for it

const DEG = Math.PI / 180;
// whether a borrowed placement's doorway is anywhere near the picture: its middle within the lens and a margin
function doorInView(L, door, cam, w, h) {
  if (!door) return true;
  const m = (door.a + door.b) / 2, S = L.spec;
  const [u, v] = door.wall === 'front' ? [m, 0] : door.wall === 'back' ? [m, S.d] : door.wall === 'left' ? [-S.w / 2, m] : [S.w / 2, m];
  const p = L.world(u, v, 1.2), e = cam.eye, y = cam.yaw || 0;
  const dx = p[0] - e[0], dz = p[2] - e[2], ahead = dx * Math.sin(y) + dz * Math.cos(y), side = dx * Math.cos(y) - dz * Math.sin(y);
  const half = Math.atan(Math.tan(((cam.fov || 70) * DEG) / 2) * (w / Math.max(1, h)));
  return ahead > -0.5 && Math.abs(Math.atan2(side, Math.max(1e-3, ahead))) < half + 0.5;
}

const CSS = await loadCss(new URL('./room-rink.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('room-rink-css')) return;
  const s = document.createElement('style');
  s.id = 'room-rink-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

// the rooms up now, for the weather and a roof that change while you're in one (a baseball room's park is open to the sky)
const rooms = new Set();
/** A fresh copy of the weather's cells (`stands_sky`). */
export function setRoomSky(field) { for (const r of rooms) r.sky(field); }
/** A venue's roof has started to move (`venue_roof`, { shut, open }: lists of tiles). */
export function setRoomRoof(msg) { for (const r of rooms) r.roof(msg); }

let warmed = null;
/** Get a rink's or a park's own drawing ready before a room that looks on it: its code, and its programs through the
 *  driver in a throwaway context nothing waits on. Asked for as you come into the building (freelook-view.js). */
export function warmRink(sport) {
  if (warmed === sport) return;
  warmed = sport;
  (sport === 'baseball' ? import('./gameday-grandstand.js').then((m) => m.warmGrandstand())
    : Promise.all([import('./gl/arena.js'), import('./gameday-rink.js')]).then(([a]) => a.warmArena(document))).catch(() => { warmed = null; });
}

/** The ice for one room: `host` is the element the room's canvas sits in. */
export function createRoomRink(host) {
  let view = null, box = null, unview = null, key = '', seat = null, dead = false;
  let sport = 'hockey', chan = null, wantCh = null;   // the sport up, the channel it's tuned to, and the one the room last asked for
  // the placements the room can be drawn from, the one it's drawn from now, and what's cut out of the stands for it
  let frames = [], frame = null, near = [], room = null, cuts = null, air = {};
  const park = () => frame?.sport === 'baseball';
  let still = null, stillUp = false;   // the empty building drawn while the real one loads (rink/standin.js), and whether it's the picture now

  function stop() {
    unview?.(); unview = null;
    try { view?.clear(); } catch { /* gone */ }
    box?.remove();
    view = null; box = null; key = ''; seat = null; chan = null;
  }
  // tuned to a game (null between games, and in the Room Lab): the view stays up, since a park takes a while to build
  function tune(channelId) {
    if (channelId === chan) return;
    chan = channelId;
    unview?.(); unview = null;
    if (!view) return;
    if (!channelId) { view.showIdle?.(); return; }
    unview = addTvView({
      isOpen: () => true,
      activeChannelId: () => channelId,
      applyOverlay(ov) {
        if (!ov) return;
        if (ov.clubsRev && wantClubs(ov.sport || sport, ov.clubsRev)) sendRaw({ type: 'tv_clubs', sport: ov.sport || sport });
        if (ov.overlayType === 'gameday') view?.apply(ov);
      },
      appendMessage() {}, showOffAir() {}, showOnAir() {}, updateTicker() {}, speak() {}, setProgramName() {}, renderSchedule() {}, renderStandings() {},
    });
    sendRaw({ type: 'tv_catchup' });
  }
  // a room's rink, and its channel from the server
  async function start(want) {
    stop();
    sport = want;
    const mine = key = want;
    box = document.createElement('div');
    box.className = 'rs-rink';
    box.setAttribute('aria-hidden', 'true');
    ensureStyles();
    host.insertBefore(box, host.firstChild);
    seat = { eye: [100, 42.5, 6], mode: 'free', yaw: 0, pitch: 0, fov: 90, ...(sport === 'baseball' ? { fit: 'v', wide: 150, near: 0.6 } : {}) };
    let v;
    try {
      v = sport === 'baseball'
        ? (await import('./gameday-grandstand.js')).createGrandstandView(box, { seat, force: true, manual: true })
        : (await import('./gameday-rink.js')).createRinkView(box, { seat, fly: false, manual: true });
    } catch (err) { console.warn('[room] the ice would not load:', err?.message); if (key === mine) stop(); return; }
    if (key !== mine || dead) { v.clear(); return; }
    view = v;
    view.setCut?.(cuts);
    if (air.field !== undefined) view.setSkyField?.(air.field);
    if (air.roof) view.setRoof?.(air.roof.shut);
    view.showIdle?.();
    // (the channel now, which may have changed while the view loaded)
    const ch = wantCh; chan = null;
    tune(ch);
  }

  // drawn from this placement now: the room and the room its opening's in (or the rooms one doorway off a room with its
  // own) left out of the stands
  function place(f) {
    frame = f;
    if (!f) return;
    cuts = f.sport === 'baseball'
      ? fieldCuts(room, f, near)
      : [rinkBox(room, f.toRink), ...near.map((n) => rinkBox(roomLayout(n.spec, []), f.toRink))].filter(Boolean).slice(0, 4);
    view?.setCut?.(cuts);
  }
  /** A room built or rebuilt: its layout, the rooms next door (`neighbours`, each with its spec in this room's frame)
   *  and the channel, with a ballpark's weather (`field`) and roof (`roof`, { tile, shut }). */
  function load(L, neighbours, channel) {
    room = L;
    frames = placementsOf(L, neighbours);
    if (!frames.length) { frame = null; stop(); return; }
    near = (neighbours || []).filter((n) => n.spec?.rink);
    if (channel) air = { field: channel.field ?? null, roof: channel.roof || null };
    place(frames.find((f) => f.zone && f.zone === frame?.zone) || frames[0]);
    if (channel && view) { view.setSkyField?.(air.field); if (air.roof) view.setRoof?.(air.roof.shut); }
    wantCh = channel?.channelId || null;
    if (frame.sport !== key) start(frame.sport); else tune(wantCh);
  }

  /** Each frame, after the room's camera is set: the ice from the same eye. `cam` is the room's ({ eye, yaw, pitch,
   *  fov }, in the Stage's world), `L` the room's layout (its `local`), `w`/`h` the canvas's size on screen.
   *  `draw` false keeps the game going and draws nothing; `wide` is how much wider than the room's the ice's lens is
   *  (for a picture used a frame or two late). Returns the lens drawn with, the tangent of half its width, or 0. */
  function tick(now, cam, L, w, h, { draw = true, wide = 1 } = {}) {
    if (!frame || !L || !cam?.eye) return 0;
    // (`turns`: its GL is up. Until then its 2-D rink can't look where you do, so the empty one is the picture)
    const up = !!(view?.turns && seat);
    stillUp = !up;
    if (box) box.style.visibility = up ? '' : 'hidden';
    // through a doorway: the ice only while the doorway is in the picture, and with two of them the one that is
    if (!doorInView(L, frame.door, cam, w, h)) {
      const other = frames.find((q) => q !== frame && doorInView(L, q.door, cam, w, h));
      if (!other) { if (up) view.tick(now, false); return 0; }
      place(other);
    }
    if (!draw) { if (up) view.tick(now, false); return 0; }
    const y = cam.yaw || 0, p = cam.pitch || 0, f = [Math.sin(y) * Math.cos(p), Math.sin(p), Math.cos(y) * Math.cos(p)];
    const R = frame.L, T = frame.T;
    const e = R.local(cam.eye), q = R.local([cam.eye[0] + f[0], cam.eye[1] + f[1], cam.eye[2] + f[2]]);
    const at = T.point(e[0], e[1], e[2]), d = T.dir(q[0] - e[0], q[1] - e[1], q[2] - e[2]);
    if (!up) {
      still ??= createStandin();
      const th = Math.tan(((cam.fov || 70) * DEG) / 2) * wide, tw = th * w / Math.max(1, h);
      return still.draw(frame.sport, at, d, tw, th) ? tw : 0;
    }
    if (park()) {
      const E = FIELD.point(at);
      seat.eye[0] = E[0]; seat.eye[1] = E[1]; seat.eye[2] = E[2];
      seat.yaw = FIELD.yaw(d); seat.pitch = FIELD.pitch(d);
      // the room's lens is its height and so is the park's
      seat.fov = Math.min(150, 2 * Math.atan(Math.tan(((cam.fov || 70) * DEG) / 2) * wide) / DEG);
      view.tick(now);
      return Math.tan((seat.fov * DEG) / 2) * w / Math.max(1, h);
    }
    seat.eye[0] = at[0]; seat.eye[1] = at[1]; seat.eye[2] = at[2];
    seat.yaw = Math.atan2(d[0], d[1]);
    seat.pitch = Math.atan2(-d[2], Math.hypot(d[0], d[1]));
    // the room's lens is its height; the seat's is its width, the same picture on this screen
    seat.fov = Math.min(150, 2 * Math.atan(Math.tan(((cam.fov || 70) * DEG) / 2) * (w / Math.max(1, h)) * wide) / DEG);
    view.tick(now);
    return Math.tan((seat.fov * DEG) / 2);
  }

  const me = {
    sky(field) { air.field = field || null; view?.setSkyField?.(air.field); },
    roof(msg) {
      const t = air.roof?.tile, has = (list) => Array.isArray(list) && list.some((p) => p[0] === t[0] && p[1] === t[1]);
      if (!t) return;
      if (has(msg?.shut)) air.roof.shut = 1; else if (has(msg?.open)) air.roof.shut = 0; else return;
      view?.setRoof?.(air.roof.shut);
    },
  };
  rooms.add(me);
  return {
    load, tick,
    get on() { return !!frame; },
    // the canvas the picture's on now: the real building's, or the empty one's till that can draw
    get canvas() { return stillUp ? still?.canvas || null : box?.querySelector('canvas') || null; },
    dispose() { dead = true; rooms.delete(me); stop(); },
  };
}

