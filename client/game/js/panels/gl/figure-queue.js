// CLOSE-UP FIGURES HANDED TO GLASS FOR ONE FRAME, posed in a frame of their own: the angler on the skiff
// (glass/rod-rig.js). Each entry is { M, recs, light }: `M` (column-major 4x4) takes the figures' metres into GLASS's
// world (tiles about the camera's ground point, as the solids sink has them), `recs` are figure-hd.js records, and
// `light` is { eye (in the figures' frame), lamps, amb } for gl/room-light-uniforms.js. The street's close-up layer
// draws them in the people pass (gl/street-hd.js drawQueued) and empties the list; whoever queued one checks
// `figureQueue.ready` first and draws its own stand-in until the layer has linked.
// `want` says somebody would queue one if the layer were up, so the people pass makes it (and links its shader).
export const figureQueue = { list: [], ready: false, want: false };
