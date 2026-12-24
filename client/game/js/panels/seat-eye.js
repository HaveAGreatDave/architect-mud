// WHERE YOUR EYES ARE ON A SEAT, and whether a camera is inside your head.
// The seat's own eye (client/shared/room-layout.js) is over the hips at one height for everybody. Your body is drawn
// on that spot from the neck down, so an eye left there looks into the cut neck, and a tall body's neck is above it.
// The eye goes out in front of the neck the way you're looking, as a head turns on its neck, and up or down by your
// height. Pure numbers, held against the posed figure by scripts/shapes/actors.mjs.
export const SEAT_EYE = {
  neck: 0.03,    // metres the neck is ahead of the seat's spot, sat on the sit clip
  ahead: 0.21,   // metres the eye is out from the neck, as on your feet (freelook-view.js FP_BODY.back)
  up: 0.78,      // metres the seated eyes rise for each 1 of `k` (your height over the crowd's) past 1, as posed: a seated body
                 // is scaled about where it rests on the seat (gl/room-people.js seatPivot), and the eyes are this far over it
};
// The way from the seat's eye to yours, metres, along tile x, tile y and up: `hd` the way the body faces (radians, the
// crowd's: forward is cos, sin), `yaw` the view's (degrees: forward is sin, -cos), `k` your height over the crowd's.
export function seatEyeOff(hd, yaw, k = 1) {
  const Y = yaw * Math.PI / 180, S = SEAT_EYE;
  return [Math.cos(hd) * S.neck + Math.sin(Y) * S.ahead, Math.sin(hd) * S.neck - Math.cos(Y) * S.ahead, S.up * (k - 1)];
}
// The middle of the posed head, from a figure's bone rows (12 floats a bone; the head is bone 4 of figure.js
// FIGURE_BONES), and whether `eye` in the same frame is within `clear` metres of it.
const HEAD = 4 * 12, MID = [0, 1.65, 0.01];
export function headMid(rows) {
  return [0, 4, 8].map((o) => rows[HEAD + o] * MID[0] + rows[HEAD + o + 1] * MID[1] + rows[HEAD + o + 2] * MID[2] + rows[HEAD + o + 3]);
}
export function eyeInHead(rows, eye, clear) {
  const h = headMid(rows);
  return Math.hypot(eye[0] - h[0], eye[1] - h[1], eye[2] - h[2]) < clear;
}
