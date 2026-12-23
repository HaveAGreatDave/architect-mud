// What proximity voice (voice.js) and the view walking you round in GLASS (freelook-view.js) share: where you and the
// people round you are, and who's talking. On its own because the view also mounts with no server (the Modelshop, the
// seat gates), and voice.js imports the live socket (net.js). Nothing here may import either.

// The view sets this (freelook-view.js voiceScene): a function that returns null, or { x, y, yaw, who(id), door(dir) }
// in the street's tiles (x east, y south, yaw in degrees from north), `who` and `door` giving [x, y, z] or null.
let scene = null;
export function setVoiceScene(fn) { scene = typeof fn === 'function' ? fn : null; }
export function voiceSceneNow() { try { return scene?.() ?? null; } catch { return null; } }

// voice.js sets this. Who's talking now: id -> { name, level, k } (k the level read, 0..1). For the ring in GLASS.
const NOBODY = new Map();
let speaking = null;
export function setVoiceSpeaking(fn) { speaking = typeof fn === 'function' ? fn : null; }
export function voiceSpeaking() { return speaking ? speaking() : NOBODY; }
