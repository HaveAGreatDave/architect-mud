// ROOM · TALKING TO SOMEBODY: while a conversation is open on the Room Stage, the camera leaves your eyes and comes in
// on who you're talking to, whole, head to foot, in the room you're both stood in. The dialogue panel (dialogue.js) docks
// down the right on a wide window and along the foot on a narrow one, and the shot leaves it clear. Their mouth moves to ORACLE's voice the way it does for any line
// (npc-bubbles.js `say` -> `npc:voice` -> room-stage.js `mouthOf`), so the shot needs nothing of its own for that.
//
// It decides nothing and sends nothing. dialogue.js says who you're talking to (`npc:talk`), the Stage says where
// their head is and where your eye is, and this works out a camera between them and eases to it and back. Somebody
// it can't find in the room (they're next door, or the Stage isn't up) leaves the panel as it always was.

import { loadCss } from '../../../shared/dom.js';

const CSS = await loadCss(new URL('./room-talk.css', import.meta.url));
function ensureStyles() {
  if (document.getElementById('room-talk-css')) return;
  const s = document.createElement('style');
  s.id = 'room-talk-css'; s.textContent = CSS;
  document.head.appendChild(s);
}

const FOV = 40;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * `head(name)` is their head in the world ([x, y up, z]) or null; `unit` is metres per room unit's metre (1, or feet
 * per metre in a room laid out in feet). `frame(now, seat)` gives the camera, or null when the shot is off.
 */
export function createTalkShot({ head, feet = () => null, unit = () => 1 }) {
  ensureStyles();
  let who = null, cur = null, t = 0, leaving = 0;

  const setLive = (on) => { document.body.classList.toggle('room-talking', on); if (!on) document.body.classList.remove('room-talk-side'); };

  function set(name) {
    if (name === who) return;
    who = name || null;
    if (!who && cur) leaving = performance.now();
    if (!who) setLive(false);
  }

  // where the camera goes for them: far enough back to show the whole of them, feet to the top of the head with
  // room above for their speech bubble, and turned so they stand in the part of the picture the panel leaves clear.
  // A wide window docks the panel down the right (`room-talk-side`) and puts them left of it; a narrow one keeps it
  // as a flat band along the foot and puts them above it.
  function goalFor(H, seat) {
    const m = unit();
    const floor = feet(who);
    const fy = floor ? floor[1] : H[1] - 1.6 * m;
    const tall = Math.max(0.5 * m, H[1] - fy + 0.15 * m);          // feet to crown
    const span = tall * 1.5;                                      // tall figures run past HEAD_Z; room for a bubble above
    const dx = H[0] - seat.eye[0], dz = H[2] - seat.eye[2], D = Math.hypot(dx, dz) || 1;
    const fx = dx / D, fz = dz / D;
    const W = innerWidth, Hh = innerHeight, aspect = W / Math.max(1, Hh);
    const side = aspect > 1.25;
    document.body.classList.toggle('room-talk-side', side);
    const box = document.getElementById('dialogue-box')?.getBoundingClientRect();
    const tv = Math.tan(FOV * Math.PI / 360), th = tv * aspect;
    // the clear part of the picture, as a fraction of the screen
    const pw = side && box ? clamp((W - box.left) / W, 0.2, 0.55) : 0;
    const ph = !side && box ? clamp((Hh - box.top) / Hh, 0.15, 0.6) : 0;
    const clearH = 1 - ph;
    const d = clamp((span / 2) / (tv * clearH), 0.9 * m, 6 * m);
    const off = 0.12 * m;
    const midY = fy + span / 2 - 0.08 * tall;
    const eye = [H[0] - fx * d + fz * off, midY, H[2] - fz * d - fx * off];
    const hz = Math.hypot(H[0] - eye[0], H[2] - eye[2]);
    const yaw0 = Math.atan2(H[0] - eye[0], H[2] - eye[2]);
    // aim so they land in the middle of the clear part: left of centre beside a side panel, above it over a band
    const yaw = yaw0 - Math.atan(pw * th);       // yaw grows to the left (gl/room.js), so turn right
    const pitch = -Math.atan(ph * tv);
    return { eye, yaw, pitch: pitch + Math.atan2(midY - eye[1], hz), fov: FOV };
  }

  function ease(goal, k) {
    for (let i = 0; i < 3; i++) cur.eye[i] += (goal.eye[i] - cur.eye[i]) * k;
    cur.yaw += wrap(goal.yaw - cur.yaw) * k;
    cur.pitch += (goal.pitch - cur.pitch) * k;
    cur.fov += (goal.fov - cur.fov) * k;
  }

  function frame(now, seat) {
    const dt = t ? Math.min(0.1, (now - t) / 1000) : 0.016;
    t = now;
    const H = who ? head(who) : null;
    if (H) {
      if (!cur) cur = { eye: [...seat.eye], yaw: seat.yaw, pitch: seat.pitch || 0, fov: seat.fov };
      leaving = 0;
      ease(goalFor(H, seat), 1 - Math.exp(-dt * 5));
      setLive(true);
      return { eye: cur.eye, yaw: cur.yaw, pitch: cur.pitch, fov: cur.fov, mode: 'free' };
    }
    setLive(false);
    if (!cur) return null;
    // back to your own eyes, quickly, then off
    if (!leaving) leaving = now;
    ease({ eye: seat.eye, yaw: seat.yaw, pitch: seat.pitch || 0, fov: seat.fov }, 1 - Math.exp(-dt * 10));
    if (now - leaving > 450) { cur = null; leaving = 0; return null; }
    return { eye: cur.eye, yaw: cur.yaw, pitch: cur.pitch, fov: cur.fov, mode: 'free' };
  }

  // the way somebody stood talking to you turns: to face you
  function faceYou(name, at, seat) {
    if (!who || name !== who || !at) return null;
    // a body faces along (sin yaw, cos yaw) in the world (gl/room-people.js AZ)
    return Math.atan2(seat.eye[0] - at[0], seat.eye[2] - at[2]);
  }

  return { set, frame, faceYou, get who() { return who; }, dispose() { setLive(false); who = null; cur = null; } };
}
