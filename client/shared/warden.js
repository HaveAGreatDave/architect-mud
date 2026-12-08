// How a WARDEN plate camera moves (docs/proposals/specter-patrols.md, "How a WARDEN behaves"): a pure function of
// the pole's id and the wall clock, so every client sees the same sweep and the server can say the same thing in
// text without sending anything. The alarm is the only state that isn't here: the server decides it and sends it.
//
// Angles are radians in the map's frame (0 east, +y south, as atan2(dy, dx) over tiles).

function fnv(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const u01 = (s) => fnv(s) / 0x100000000;

export const WARDEN = {
  SWEEP_S: 14,        // one sweep, side to side and back
  ARC: 1.9,           // how wide it sweeps, radians
  HOLD: 0.18,         // the share of each half spent paused at the end
  BLINK_S: 2.2,       // the status light's period
  TRACK_WINDOW_S: 600,// a walker is tracked by a pole at most once a window
  TRACK_P: 0.35,      // the chance it bothers in a window
  TRACK_S: 6,         // how long it follows somebody
  ALARM_S: 10,        // an alarm runs this long after the last sighting
};

// Where it looks while it's scanning: { pan, tilt, zoom 0..1, lit }. `aim` is the middle of its sweep: the pole stands
// on a corner, so it faces the middle of the crossing.
export function wardenScan(id, aim, tSec) {
  const W = WARDEN, ph = ((tSec / W.SWEEP_S) + u01(id + 'p')) % 1;
  // a half is a pause at one end, a turn, a pause at the other; smootherstep through the turn
  const half = ph < 0.5 ? ph * 2 : (1 - ph) * 2;
  const q = Math.min(1, Math.max(0, (half - W.HOLD) / (1 - 2 * W.HOLD)));
  const e = q * q * q * (q * (q * 6 - 15) + 10);
  const pan = aim + (e - 0.5) * W.ARC;
  // the lens racks out while it's paused and back in to turn
  const paused = half < W.HOLD || half > 1 - W.HOLD;
  const zoom = paused ? Math.sin(Math.PI * Math.min(1, (half < W.HOLD ? half : 1 - half) / W.HOLD)) * 0.8 : 0;
  const tilt = 0.32 + 0.06 * Math.sin(tSec * 0.7 + u01(id + 't') * 6);
  const lit = ((tSec / W.BLINK_S) + u01(id + 'b')) % 1 < 0.12;
  return { pan, tilt, zoom, lit };
}

// Whether this pole picks this walker up in this window, and when inside it; null if not. The server says the line
// for it and the client turns the head: one answer for both.
export function wardenTrackWindow(id, who, tSec) {
  const W = WARDEN, win = Math.floor(tSec / W.TRACK_WINDOW_S);
  if (u01(`${id}|${who}|${win}`) >= W.TRACK_P) return null;
  return { win, from: win * W.TRACK_WINDOW_S };
}

// The pole's aim at the middle of its crossing: from its corner back toward the tile's centre.
export const wardenAim = (s) => Math.atan2(-s.oy, -s.ox);
