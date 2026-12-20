// THE MATRIX OF A FRAME PAINTED ON ANOTHER THREAD (docs/proposals/glass-120.md "Rooms on the worker").
//
// The page puts things over a room by the matrix GLASS last drew the rooms with: names over heads, a TV's buttons, a
// panel's page on its glass, a hologram's prompts. With the street's worker painting (glass/foot-host.js) the page's own
// scene stops drawing, so that matrix stood still, and was gone once the page let its scene go. The worker sends back the
// one each shown frame was drawn with, kept here by view id, and world.js glInteriorProject and glInteriorVP read it first.
export const REMOTE_VP = new Map();   // view id -> { vp: the view-projection, o: [x, y], the window's origin it's about }
